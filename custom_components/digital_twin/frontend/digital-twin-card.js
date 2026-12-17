// Dashboard card: the digital twin in 3D or as a plan, from a preset view.
//
//   type: custom:digital-twin-card
//   view: 3d                 # or plan
//   preset: top              # overview, top, north, east, south, west
//   level: Erdgeschoss       # name or id: 3D shows up to this storey, the plan shows this level
//   bleloc: false            # hide the devices located by BLE-Loc (shown by default)
//
// Loaded on every dashboard by the integration (frontend extra module).

import { STYLES } from "./styles.js";
import { levelBounds, normalizeConfig, roomSensors, stateOf, storeyLevels, tapTarget } from "./model.js";
import { STATIC_DEFS, renderPlan } from "./render2d.js";
import { skyState } from "./astro.js";
import { weatherState } from "./weather.js";
import { isImperial } from "./units.js";
import { bleDevicesOnStorey, placeBleDevices, subscribeBleloc, unsubscribeBleloc, updateBlelocLayer } from "./bleloc.js";

const PANEL_PATH = "/digital-twin";

// Camera direction per preset: compass azimuth (empty = the default diagonal) and elevation.
const PRESETS = {
  overview: { azimuth: null, elevation: 40 },
  top: { azimuth: null, elevation: 90 },
  north: { azimuth: 0, elevation: 25 },
  east: { azimuth: 90, elevation: 25 },
  south: { azimuth: 180, elevation: 25 },
  west: { azimuth: 270, elevation: 25 },
};

const CARD_CSS = `
:host { height: 100%; }
ha-card { height: 100%; display: flex; flex-direction: column; overflow: hidden; position: relative; }
.title { padding: 12px 16px 8px; font-size: 16px; font-weight: 500; color: var(--dt-text); }
.stage { flex: 1 1 auto; min-height: 0; aspect-ratio: 16 / 10; border-radius: inherit; }
.stage.fixed { aspect-ratio: auto; }
.title + .stage { border-top-left-radius: 0; border-top-right-radius: 0; }
.open {
  position: absolute; right: 8px; top: 8px; z-index: 3; width: 36px; height: 36px; border: 0; border-radius: 50%;
  background: var(--dt-card); color: var(--dt-text); box-shadow: 0 1px 4px rgba(0,0,0,.25); cursor: pointer;
  display: flex; align-items: center; justify-content: center; padding: 0;
}
.open svg { width: 20px; height: 20px; fill: currentColor; }
.msg { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 16px; text-align: center; color: var(--dt-text2); }
.stage svg.plan { cursor: default; }
[hidden] { display: none !important; }
/* A card that does not turn lets the page scroll on touch screens. */
.stage:not(.interactive) { touch-action: auto; }
`;

const ICON_OPEN = "M14,3V5H17.59L7.76,14.83L9.17,16.24L19,6.41V10H21V3M19,19H5V5H12V3H5C3.89,3 3,3.9 3,5V19A2,2 0 0,0 5,21H19A2,2 0 0,0 21,19V12H19V19Z";

/** "on", "off", true, false, "auto"/empty -> true, false or null (automatic). */
function flag(v) {
  if (v === undefined || v === null || v === "" || v === "auto") return null;
  if (typeof v === "string") return !["false", "off", "no", "0"].includes(v.toLowerCase());
  return !!v;
}

class DigitalTwinCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = null;
    this._twinConfig = null;
    this._twin = null;
    this._visible = true;
    this._connected = false;
    this._bleRaw = [];
    this._bleOk = false;
    this._bleSub = null;
  }

  // ------------------------------------------------------------ Lovelace API

  static getStubConfig() {
    return { view: "3d", preset: "overview" };
  }

  static getConfigForm() {
    const opts = (o) => Object.entries(o).map(([value, label]) => ({ value, label }));
    return {
      schema: [
        { name: "title", selector: { text: {} } },
        {
          type: "grid",
          name: "",
          schema: [
            { name: "view", selector: { select: { mode: "dropdown", options: opts({ "3d": "3D", plan: "Plan (2D)" }) } } },
            {
              name: "preset",
              selector: {
                select: {
                  mode: "dropdown",
                  options: opts({ overview: "Overview", top: "From above (bird's eye)", north: "From the north", east: "From the east", south: "From the south", west: "From the west" }),
                },
              },
            },
          ],
        },
        { name: "level", selector: { text: {} } },
        {
          type: "grid",
          name: "",
          schema: [
            { name: "roof", selector: { select: { mode: "dropdown", options: opts({ auto: "Automatic", on: "Show", off: "Hide" }) } } },
            { name: "trees", selector: { select: { mode: "dropdown", options: opts({ auto: "Automatic", on: "Show", off: "Hide" }) } } },
            { name: "zoom", selector: { number: { min: 0.3, max: 5, step: 0.1, mode: "box" } } },
            { name: "height", selector: { text: {} } },
            { name: "elevation", selector: { number: { min: 0, max: 90, step: 5, mode: "box", unit_of_measurement: "°" } } },
          ],
        },
        {
          type: "grid",
          name: "",
          schema: [
            { name: "labels", selector: { boolean: {} } },
            { name: "bleloc", selector: { boolean: {} }, default: true },
            { name: "interactive", selector: { boolean: {} } },
            { name: "auto_rotate", selector: { boolean: {} } },
            { name: "hide_open_button", selector: { boolean: {} } },
          ],
        },
      ],
      computeLabel: (s) =>
        ({
          title: "Title",
          view: "View",
          preset: "Camera",
          level: "Level",
          roof: "Roof",
          trees: "Trees",
          zoom: "Zoom",
          height: "Height",
          elevation: "Camera angle",
          labels: "Room labels",
          bleloc: "BLE-Loc devices",
          interactive: "Turn and zoom with the mouse",
          auto_rotate: "Rotate slowly",
          hide_open_button: "Hide the button that opens the panel",
        })[s.name],
      computeHelper: (s) =>
        ({
          level: "Name of a level, e.g. Erdgeschoss. 3D shows this storey and everything below it; the plan shows this level.",
          height: "e.g. 400px. Empty: 16:10, or the size of the section grid.",
          elevation: "Empty: the preset's angle. 90° looks straight down.",
          roof: "Automatic hides the roof when you look at a level from above.",
          trees: "Automatic hides the trees when you look at a level from above.",
          bleloc: "Devices located by the BLE-Loc integration, when it is installed.",
        })[s.name],
    };
  }

  setConfig(config) {
    if (!config) throw new Error("Invalid configuration");
    const view = config.view || "3d";
    if (!["3d", "plan"].includes(view)) throw new Error('view must be "3d" or "plan"');
    if (config.preset && !PRESETS[config.preset]) throw new Error(`Unknown preset "${config.preset}". Use: ${Object.keys(PRESETS).join(", ")}`);
    const old = this._config;
    this._config = { ...config, view };
    // A new view type rebuilds the card; other changes only move the camera or redraw.
    if (old && old.view !== view) this._teardown();
    this._render();
  }

  getCardSize() {
    return 6;
  }

  getGridOptions() {
    return { columns: 12, rows: 6, min_rows: 3, min_columns: 4 };
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    const dark = !!hass.themes?.darkMode;
    if (dark !== this.hasAttribute("dark")) this.toggleAttribute("dark", dark);
    if (first) this._load();
    else this._onHass();
  }

  connectedCallback() {
    this._connected = true;
    this._io = new IntersectionObserver((entries) => {
      this._visible = entries.some((e) => e.isIntersecting);
      this._run();
    });
    this._io.observe(this);
    this._render();
    if (this._hass && this._twinConfig) {
      this._show();
      this._subscribeBleloc();
    }
  }

  disconnectedCallback() {
    this._connected = false;
    this._io?.disconnect();
    // Browsers allow only a few WebGL contexts, so a hidden card gives its own back.
    this._teardown();
  }

  // ------------------------------------------------------------ data

  async _load() {
    try {
      const data = await this._hass.callWS({ type: "digital_twin/get" });
      this._twinConfig = normalizeConfig(data);
      this._error = null;
    } catch (err) {
      this._error = `Could not load the floor plan: ${err.message || err}`;
    }
    this._render();
    this._show();
    this._subscribeBleloc();
    try {
      this._unsub = await this._hass.connection.subscribeMessage(
        async (ev) => {
          if (this._twinConfig && ev.revision === this._twinConfig.revision) return;
          this._twinConfig = normalizeConfig(await this._hass.callWS({ type: "digital_twin/get" }));
          this._show();
        },
        { type: "digital_twin/subscribe" }
      );
    } catch (e) {
      /* live reload of the layout is optional */
    }
  }

  _level() {
    const want = this._config.level;
    const levels = this._twinConfig?.levels || [];
    if (want) {
      const w = String(want).toLowerCase();
      const hit = levels.find((l) => l.id === want) || levels.find((l) => (l.name || "").toLowerCase() === w);
      if (hit) return hit;
    }
    return null;
  }

  // ------------------------------------------------------------ DOM

  _render() {
    if (!this._config) return;
    const c = this._config;
    if (!this._built) {
      this._built = true;
      this.shadowRoot.innerHTML = `
        <style>${STYLES}${CARD_CSS}</style>
        <ha-card>
          <div class="title" hidden></div>
          <div class="stage">
            <svg class="plan" xmlns="http://www.w3.org/2000/svg"></svg>
            <div class="host3d"></div>
            <div class="msg" hidden></div>
            <button class="open" title="Open Digital Twin"><svg viewBox="0 0 24 24"><path d="${ICON_OPEN}"/></svg></button>
          </div>
        </ha-card>`;
      const $ = (s) => this.shadowRoot.querySelector(s);
      this.$title = $(".title");
      this.$stage = $(".stage");
      this.$svg = $("svg.plan");
      this.$host3d = $(".host3d");
      this.$msg = $(".msg");
      this.$open = $(".open");
      this.$open.addEventListener("click", () => {
        history.pushState(null, "", PANEL_PATH);
        window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
      });
      this.$svg.addEventListener("click", (e) => {
        const ble = e.target.closest?.("[data-ble-entity]")?.dataset.bleEntity;
        if (ble) return this._moreInfo(ble);
        const id = e.target.closest?.("[data-id]")?.dataset.id;
        if (id) this._tap(id);
        return undefined;
      });
      this._ro = new ResizeObserver(() => {
        if (this._config?.view === "plan") this._drawPlan(true);
      });
      this._ro.observe(this.$stage);
    }
    this.$title.hidden = !c.title;
    this.$title.textContent = c.title || "";
    const h = c.height;
    this.$stage.classList.toggle("fixed", !!h);
    this.$stage.style.height = h ? (typeof h === "number" || /^\d+$/.test(h) ? `${h}px` : h) : "";
    this.$open.hidden = !!c.hide_open_button;
    this.$svg.style.display = c.view === "plan" ? "" : "none";
    this.$host3d.style.display = c.view === "3d" ? "" : "none";
    const msg = this._error || (this._twinConfig && !this._twinConfig.levels.length ? "No floor plan yet. Draw your home in the Digital Twin panel." : "");
    this.$msg.hidden = !msg;
    this.$msg.textContent = msg;
    if (this._hass && this._twinConfig) this._show();
  }

  _teardown() {
    if (this._twin) {
      this._twin.dispose();
      this._twin = null;
    }
    if (!this._connected) {
      const sub = this._bleSub;
      this._bleSub = null;
      if (sub?.unsub) unsubscribeBleloc(sub.unsub);
    }
    if (this._unsub && !this._connected) {
      this._unsub();
      this._unsub = null;
      this._hass = null;
    }
  }

  // ------------------------------------------------------------ BLE-Loc

  /** Devices located by BLE-Loc; nothing shows without it. Retried when the card is shown again. */
  async _subscribeBleloc() {
    if (this._bleSub || !this._hass || !this._connected || !this._twinConfig) return;
    const token = {};
    this._bleSub = token;
    const unsub = await subscribeBleloc(this._hass, (devices) => this._onBleloc(devices));
    if (this._bleSub !== token) {
      unsubscribeBleloc(unsub);
      return;
    }
    token.unsub = unsub;
    this._bleOk = !!unsub;
    if (!unsub) this._bleRaw = [];
    this._onBleloc(this._bleRaw);
  }

  _bleOn() {
    return this._bleOk && flag(this._config?.bleloc) !== false;
  }

  _blePlaced() {
    return this._bleOn() && this._twinConfig ? placeBleDevices(this._bleRaw, this._twinConfig.levels) : [];
  }

  _onBleloc(devices) {
    this._bleRaw = devices;
    if (!this._twinConfig || !this._config) return;
    if (this._twin) this._twin.setBleloc(this._blePlaced());
    if (this._config.view !== "plan") return;
    const layer = this.$svg?.querySelector(".dt-ble-layer");
    const level = this._planLevel();
    if (layer && level && this._vp && !this._raf) {
      updateBlelocLayer(layer, bleDevicesOnStorey(this._blePlaced(), level, this._twinConfig.levels), 1 / this._vp.s);
    } else if (this._bleOn() && !this._raf) {
      this._raf = requestAnimationFrame(() => {
        this._raf = null;
        this._drawPlan();
      });
    }
  }

  _show() {
    if (!this._connected || !this._twinConfig || !this._config) return;
    if (this._config.view === "plan") this._drawPlan(true);
    else this._show3d();
  }

  // ------------------------------------------------------------ 3D

  _options3d() {
    const c = this._config;
    const level = this._level();
    const preset = PRESETS[c.preset || "overview"];
    const elevation = c.elevation ?? preset.elevation;
    let roof = flag(c.roof);
    // Looking down at one level: the roof and the tree tops would cover it.
    const fromAbove = !!level && elevation >= 60;
    if (roof === null) roof = !fromAbove;
    let trees = flag(c.trees);
    if (trees === null) trees = !fromAbove;
    return {
      focusId: level ? level.id : null,
      showRoof: roof,
      cut: c.cut ?? 1,
      explode: c.explode ?? 0,
      labels: c.labels ?? true,
      underground: !!c.underground,
      bleloc: flag(c.bleloc) !== false,
      trees,
      roomMode: c.room_mode || "auto",
    };
  }

  async _show3d() {
    try {
      if (!this._twin) {
        const mod = await import("./render3d.js");
        if (this._twin || !this._connected || this._config.view !== "3d") return;
        this._twin = new mod.Twin3D(this.$host3d, {
          onTap: (id, o) => this._tap(id, o.long),
          onMoreInfo: (entityId) => this._moreInfo(entityId),
        });
        this._viewKey = "";
      }
      const t = this._twin;
      t.setOptions(this._options3d());
      t.setConfig(this._twinConfig);
      t.setHass(this._hass);
      t.setBleloc(this._blePlaced());
      t.resize();
      const c = this._config;
      t.controls.enabled = !!c.interactive;
      this.$stage.classList.toggle("interactive", !!c.interactive);
      t.renderer.domElement.style.touchAction = c.interactive ? "none" : "auto";
      t.controls.autoRotate = !!c.auto_rotate;
      t.controls.autoRotateSpeed = 0.6;
      // Move the camera only when the view settings change, not on every state update.
      const key = JSON.stringify([c.preset, c.level, c.camera, c.azimuth, c.elevation, c.zoom, this._options3d()]);
      if (key !== this._viewKey) {
        this._viewKey = key;
        this._applyView();
      }
      this._run();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("digital-twin-card 3D", err);
      this._error = `3D is not available: ${err.message || err}`;
      this.$msg.hidden = false;
      this.$msg.textContent = this._error;
    }
  }

  _applyView() {
    const c = this._config;
    const preset = PRESETS[c.preset || "overview"];
    if (c.camera?.position && c.camera?.target) {
      this._twin.setView({ position: c.camera.position, target: c.camera.target });
      return;
    }
    this._twin.setView({
      azimuth: c.azimuth ?? preset.azimuth,
      elevation: c.elevation ?? preset.elevation,
      zoom: c.zoom ?? 1,
    });
  }

  _run() {
    if (!this._twin) return;
    if (this._visible && this._connected) this._twin.start();
    else this._twin.stop();
  }

  // ------------------------------------------------------------ plan

  _planLevel() {
    const levels = this._twinConfig.levels;
    return this._level() || levels.find((l) => l.kind === "floor") || levels[0] || null;
  }

  _drawPlan(refit = false) {
    if (!this._twinConfig || this._config.view !== "plan") return;
    const level = this._planLevel();
    if (!level) {
      this.$svg.innerHTML = "";
      return;
    }
    const rect = this.$stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    if (refit || !this._vp || this._vp.id !== level.id) {
      // The level itself fills the card; the garden around it shows where there is room.
      // The house levels of the storey (ground floor and garage, not the plot) fill the card.
      const house = storeyLevels(level, this._twinConfig.levels).filter((l) => l.kind !== "garden" && l.elements.length);
      const b = house.length
        ? house.map((l) => levelBounds(l, [])).reduce((a, c) => ({ minX: Math.min(a.minX, c.minX), minY: Math.min(a.minY, c.minY), maxX: Math.max(a.maxX, c.maxX), maxY: Math.max(a.maxY, c.maxY) }))
        : levelBounds(level, this._twinConfig.levels);
      const bw = Math.max(200, b.maxX - b.minX);
      const bh = Math.max(200, b.maxY - b.minY);
      const pad = 16;
      const s = Math.min((rect.width - pad * 2) / bw, (rect.height - pad * 2) / bh) * (this._config.zoom ?? 1);
      this._vp = { id: level.id, s, x: rect.width / 2 - ((b.minX + b.maxX) / 2) * s, y: rect.height / 2 - ((b.minY + b.maxY) / 2) * s };
    }
    const vp = this._vp;
    const hass = this._hass;
    const settings = this._twinConfig.settings;
    const night = stateOf(hass, "sun.sun")?.state === "below_horizon";
    this.$stage.classList.toggle("night", !!night);
    const next = new Map();
    const body = renderPlan({
      level,
      levels: this._twinConfig.levels,
      hass,
      settings,
      mode: "live",
      px: 1 / vp.s,
      roomMode: this._config.room_mode || "auto",
      night,
      selectedId: null,
      draft: null,
      preview: null,
      snapPoint: null,
      view: { minX: -vp.x / vp.s, minY: -vp.y / vp.s, maxX: (rect.width - vp.x) / vp.s, maxY: (rect.height - vp.y) / vp.s },
      prev: this._prevAnim || new Map(),
      next,
      areas: hass.areas || {},
      imperial: isImperial(hass, settings),
      sun: skyState(hass).sun,
      weather: settings.weather_fx !== false ? weatherState(hass, settings) : null,
      bleloc: this._bleOn() ? bleDevicesOnStorey(this._blePlaced(), level, this._twinConfig.levels) : null,
    });
    this._prevAnim = next;
    this.$svg.innerHTML = `<defs>${STATIC_DEFS}</defs><g transform="translate(${vp.x},${vp.y}) scale(${vp.s})">${body}</g>`;
    declutter(this.$svg);
  }

  _onHass() {
    if (!this._twinConfig || !this._config) return;
    if (this._config.view === "3d") {
      if (this._twin) this._twin.setHass(this._hass);
      return;
    }
    // Redraw the plan only when one of its entities changed.
    const ids = this._planEntities();
    const states = this._hass.states;
    const sig = ids.map((id) => states[id]);
    if (this._sig && sig.length === this._sig.length && sig.every((s, i) => s === this._sig[i])) return;
    this._sig = sig;
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = null;
      this._drawPlan();
    });
  }

  _planEntities() {
    const level = this._planLevel();
    if (!level) return [];
    if (this._idsFor === level && this._ids) return this._ids;
    // Every entity id mentioned by the level, plus the sun and the weather.
    const ids = new Set(["sun.sun"]);
    const wx = weatherState(this._hass, this._twinConfig.settings);
    if (wx?.entity) ids.add(wx.entity);
    // The plan shows the whole storey (garden, ground floor, garage).
    const elements = storeyLevels(level, this._twinConfig.levels).flatMap((l) => l.elements);
    const json = JSON.stringify(elements);
    for (const m of json.matchAll(/"([a-z_]+\.[a-z0-9_]+)"/g)) if (this._hass.states[m[1]]) ids.add(m[1]);
    // Room sensors are found through their areas.
    for (const el of elements) {
      if (el.type === "room") for (const v of Object.values(roomSensors(this._hass, el))) if (v) ids.add(v);
    }
    this._idsFor = level;
    this._ids = [...ids];
    return this._ids;
  }

  // ------------------------------------------------------------ taps

  _tap(id, long = false) {
    for (const level of this._twinConfig?.levels || []) {
      const el = level.elements.find((e) => e.id === id);
      if (!el) continue;
      const { entity, toggle } = tapTarget(this._hass, el, long);
      if (!entity) return;
      if (toggle) this._hass.callService("homeassistant", "toggle", { entity_id: entity });
      else this._moreInfo(entity);
      return;
    }
  }

  _moreInfo(entityId) {
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }
}

/** Hide plan labels that would overlap; higher data-lbl wins (as in the panel). */
function declutter(svg) {
  const labels = [...svg.querySelectorAll("[data-lbl]")];
  if (!labels.length) return;
  const items = labels
    .map((el, i) => ({ el, i, prio: Number(el.dataset.lbl) || 1, r: el.getBoundingClientRect() }))
    .sort((a, b) => b.prio - a.prio || a.i - b.i);
  const hit = (a, b) => a.left < b.right + 2 && a.right + 2 > b.left && a.top < b.bottom + 2 && a.bottom + 2 > b.top;
  const placed = [];
  for (const it of items) {
    if (!it.r.width) continue;
    if (placed.some((r) => hit(it.r, r))) it.el.style.display = "none";
    else placed.push(it.r);
  }
}

if (!customElements.get("digital-twin-card")) {
  customElements.define("digital-twin-card", DigitalTwinCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "digital-twin-card",
    name: "Digital Twin",
    description: "Your home in 3D or as a plan, from a preset view: overview, from above, or from one side.",
    preview: false,
    documentationURL: "https://github.com/mKenfenheuer/ha-digital-twin#dashboard-card",
  });
}

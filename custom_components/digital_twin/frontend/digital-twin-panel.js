// <digital-twin-panel>: sidebar panel with a live 2D plan, a 3D twin and an editor.

import { STYLES } from "./styles.js";
import {
  DEFAULT_SETTINGS,
  LEVEL_KINDS,
  LINE_KINDS,
  SHAPE_KINDS,
  formatValue,
  numericState,
  powerWatts,
  stateText,
  ROOF_STYLES,
  areaIndex,
  clone,
  dist,
  domainOf,
  emptyConfig,
  esc,
  levelBounds,
  storeys,
  storeyLevels,
  newElement,
  newLevel,
  normalizeConfig,
  openingGeometry,
  pointInPolygon,
  projectOnSegment,
  roomSensors,
  tapTarget,
  snapTo,
  stateOf,
  uid,
} from "./model.js";
import { STATIC_DEFS, renderPlan } from "./render2d.js";
import {
  elementSections,
  entityDatalists,
  fallbackValue,
  fromForm,
  levelSections,
  renderFallbackForm,
  sectionData,
  settingsSections,
} from "./inspector.js";
import * as I from "./icons.js";
import { moonPhasePath, skyState } from "./astro.js";
import { weatherState } from "./weather.js";
import { formatLength, isImperial, parseLength } from "./units.js";
import { bleDevicesOnStorey, placeBleDevices, subscribeBleloc, unsubscribeBleloc, updateBlelocLayer } from "./bleloc.js";

const tile = (svg) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
const RAIN_TILE = tile(
  `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><g stroke="rgba(100,140,195,0.6)" stroke-width="1.4" stroke-linecap="round">${[
    [8, 4], [30, 50], [52, 20], [74, 80], [96, 36], [18, 92], [62, 104], [110, 70], [40, 6], [86, 2], [4, 60], [100, 100],
  ]
    .map(([x, y]) => `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + 14}"/>`)
    .join("")}</g></svg>`
);
const SNOW_TILE = tile(
  `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><g fill="white" stroke="rgba(0,0,0,0.18)" stroke-width="0.6">${[
    [10, 10, 2.2], [40, 60, 1.6], [70, 25, 2.5], [100, 80, 1.8], [25, 100, 2], [85, 50, 1.4], [55, 95, 2.2], [110, 15, 1.7],
  ]
    .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`)
    .join("")}</g></svg>`
);
const HAIL_TILE = tile(
  `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><g fill="white" stroke="rgba(0,0,0,0.25)" stroke-width="0.8">${[
    [12, 20], [48, 70], [80, 30], [104, 96], [30, 108], [66, 4],
  ]
    .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.8"/>`)
    .join("")}</g></svg>`
);
import { buildDemo } from "./demo.js";
import { deviceInfo } from "./glyphs.js";

const TOOLS = [
  { id: "select", icon: I.mdiCursorDefaultOutline, label: "Select" },
  { id: "wall", icon: I.mdiWall, label: "Wall" },
  { id: "rect", icon: I.mdiVectorSquare, label: "Room" },
  { id: "room", icon: I.mdiVectorPolygon, label: "Polygon" },
  { id: "door", icon: I.mdiDoor, label: "Door" },
  { id: "window", icon: I.mdiWindowClosedVariant, label: "Window" },
  { id: "device", icon: I.mdiLightbulbOnOutline, label: "Device" },
  "-",
  { id: "shape", icon: I.mdiFlower, label: "Garden" },
  { id: "tree", icon: I.mdiTree, label: "Tree" },
  { id: "roof", icon: I.mdiHomeRoof, label: "Roof" },
  { id: "column", icon: I.mdiPillar, label: "Column" },
  { id: "pv", icon: I.mdiSolarPanel, label: "PV" },
  { id: "line", icon: I.mdiVectorPolyline, label: "Line" },
  { id: "label", icon: I.mdiFormatText, label: "Text" },
];

const LEVEL_ICONS = {
  floor: I.mdiLayersOutline,
  basement: I.mdiLayersOutline,
  attic: I.mdiHomeRoof,
  roof: I.mdiHomeRoof,
  garage: I.mdiHomeOutline,
  garden: I.mdiFlower,
  other: I.mdiLayersOutline,
};

const STRUCTURAL = new Set(["units", "kind", "visual", "style", "entity", "area_id", "_length", "floor_id", "name", "cover_type", "overhead", "floor_heating", "floor", "flights"]);

const svgIcon = (path, cls = "") => `<svg class="mdi ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;

const iconButton = (attrs, path, label, extra = "") =>
  `<button class="icon-btn" ${attrs} title="${esc(label)}" aria-label="${esc(label)}" ${extra}>${svgIcon(path)}</button>`;

const HINTS = {
  select: "Click to select · drag to move · click a length to type it · Del removes · Shift: no snapping",
  wall: "Click to start, click for each corner · type a number for an exact length · double-click, Enter or Esc to stop",
  rect: "Drag to draw a rectangular room (walls are added automatically)",
  room: "Click the corners · click the first point or double-click to close",
  door: "Click on a wall to place a door",
  window: "Click on a wall to place a window",
  device: "Click to place a device, then choose its entity on the right",
  shape: "Draw lawn, beds, paths, terrace, pool … (choose the kind above)",
  tree: "Click to plant a tree",
  column: "Click to place a column (for example under a canopy or a carport roof)",
  roof: "Draw the roof outline (4 corners for gable or hip roofs)",
  label: "Click to place a text label",
  pv: "Draw the PV area on the roof; the first edge is the module row (eaves) direction",
  line: "Click the points of a supply line (electricity, gas, water …) · double-click to finish",
};

const ROOM_MODES = {
  auto: "Lights & heating",
  temperature: "Temperature",
  humidity: "Humidity",
  occupancy: "Occupancy",
  none: "Plain",
};

const PLACEABLE_DOMAINS = new Set([
  "light", "switch", "fan", "climate", "cover", "media_player", "camera", "lock", "vacuum",
  "valve", "water_heater", "humidifier", "lawn_mower",
]);

const store = {
  get: (k, d) => {
    try {
      const v = localStorage.getItem(`digital-twin:${k}`);
      return v === null ? d : JSON.parse(v);
    } catch (e) {
      return d;
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem(`digital-twin:${k}`, JSON.stringify(v));
    } catch (e) {
      /* private mode */
    }
  },
};

function setPath(obj, path, value) {
  const keys = path.split(".");
  let o = obj;
  for (const k of keys.slice(0, -1)) {
    if (typeof o[k] !== "object" || o[k] === null) o[k] = {};
    o = o[k];
  }
  const last = keys[keys.length - 1];
  if (value === null || value === undefined || value === "") delete o[last];
  else o[last] = value;
}

class DigitalTwinPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = null;
    this._savedJson = "";
    this._view = store.get("view", "plan");
    this._levelId = store.get("level", null);
    this._roomMode = store.get("roomMode", "auto");
    // bleloc: devices located by BLE-Loc, in the plan and in 3D (shown only when BLE-Loc answers).
    this._opts3d = { explode: 0, cut: 1, showRoof: true, focusId: null, labels: true, bleloc: true, ...store.get("opts3d", {}) };
    delete this._opts3d.wallFactor;
    this._toolOpts = { thickness: 20, shapeKind: "lawn", shapeMode: "rect", roofMode: "rect", rectWalls: true, ...store.get("toolOpts", {}) };
    this._tool = "select";
    this._selectedId = null;
    this._vp = {};
    this._undo = [];
    this._redo = [];
    this._draft = null;
    this._drag = null;
    this._preview = null;
    this._snapPoint = null;
    this._prevAnim = new Map();
    this._pointers = new Map();
    this._areas = {};
    this._floors = {};
    this._sideOpen = false;
    this._bleRaw = [];
    this._bleOk = false;
    this._bleSub = null;
    this._onKey = this._onKey.bind(this);
    this._onBeforeUnload = (e) => {
      if (this._dirty()) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
  }

  // ------------------------------------------------------------------ HA props

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (this._menuButton) this._menuButton.hass = hass;
    const dark = !!hass.themes?.darkMode;
    if (dark !== this.hasAttribute("dark")) this.toggleAttribute("dark", dark);
    if (first) this._init();
    else this._onHassChanged();
  }

  get hass() {
    return this._hass;
  }

  set narrow(v) {
    this._narrow = v;
    if (this._menuButton) this._menuButton.narrow = v;
  }

  set panel(p) {
    this._panel = p;
  }

  set route(r) {
    this._route = r;
  }

  connectedCallback() {
    if (!this._shell) this._buildShell();
    window.addEventListener("keydown", this._onKey);
    window.addEventListener("beforeunload", this._onBeforeUnload);
    if (this._twin && this._view === "3d") this._twin.start();
    // Opened again: BLE-Loc may have been installed meanwhile.
    if (this._config) this._subscribeBleloc();
    // Sun, moon and shadows move with time even when no state changes.
    clearInterval(this._clock);
    this._clock = setInterval(() => {
      this._sky = null;
      this._renderSky();
      if (this._view === "plan") this._scheduleDraw();
    }, 60000);
  }

  disconnectedCallback() {
    window.removeEventListener("keydown", this._onKey);
    window.removeEventListener("beforeunload", this._onBeforeUnload);
    if (this._twin) this._twin.stop();
    clearInterval(this._clock);
    this._unsubscribeBleloc();
  }

  // ------------------------------------------------------------------ setup

  _buildShell() {
    this._shell = true;
    this.shadowRoot.innerHTML = `
      <style>${STYLES}</style>
      <div class="root">
        <header><div class="toolbar"></div><div class="levelbar"></div></header>
        <div class="bannerbox"></div>
        <div class="body">
          <nav class="tools"></nav>
          <div class="stage">
            <svg class="plan" xmlns="http://www.w3.org/2000/svg"></svg>
            <div class="weatherfx"></div>
            <div class="host3d"></div>
            <div class="overlay"></div>
            <div class="energybox"></div>
            <div class="skybox"></div>
          </div>
          <aside class="side"></aside>
        </div>
        <div class="dls"></div>
        <input type="file" accept="application/json,.json" hidden>
      </div>`;
    const $ = (s) => this.shadowRoot.querySelector(s);
    this.$root = $(".root");
    this.$toolbar = $(".toolbar");
    this.$levelbar = $(".levelbar");
    this.$banner = $(".bannerbox");
    this.$tools = $(".tools");
    this.$stage = $(".stage");
    this.$svg = $("svg.plan");
    this.$host3d = $(".host3d");
    this.$overlay = $(".overlay");
    this.$energy = $(".energybox");
    this.$sky = $(".skybox");
    this.$wx = $(".weatherfx");
    this.$side = $(".side");
    this.$dls = $(".dls");
    this.$file = $("input[type=file]");

    const root = this.shadowRoot;
    root.addEventListener("click", (e) => this._onClick(e));
    root.addEventListener("change", (e) => this._onChange(e));
    root.addEventListener("input", (e) => this._onInput(e));
    this.$file.addEventListener("change", () => this._importFile());

    const svg = this.$svg;
    svg.addEventListener("pointerdown", (e) => this._onPointerDown(e));
    svg.addEventListener("pointermove", (e) => this._onPointerMove(e));
    svg.addEventListener("pointerup", (e) => this._onPointerUp(e));
    svg.addEventListener("pointercancel", (e) => this._onPointerUp(e, true));
    svg.addEventListener("pointerleave", () => {
      if (this._preview || this._snapPoint) {
        this._preview = null;
        this._snapPoint = null;
        this._scheduleDraw();
      }
    });
    svg.addEventListener("dblclick", (e) => this._onDblClick(e));
    svg.addEventListener("wheel", (e) => this._onWheel(e), { passive: false });
    svg.addEventListener("contextmenu", (e) => {
      if (this._view === "edit" && this._draft) {
        e.preventDefault();
        this._finishDraft();
      }
    });
    this._ro = new ResizeObserver(() => this._scheduleDraw());
    this._ro.observe(this.$stage);
  }

  async _init() {
    if (!this._shell) this._buildShell();
    this._renderAll();
    try {
      const data = await this._hass.callWS({ type: "digital_twin/get" });
      this._loadConfig(data);
    } catch (err) {
      this._loadConfig(emptyConfig());
      this._toast(`Could not load layout: ${err.message || err}`);
    }
    this._loadRegistries();
    this._subscribe();
    this._subscribeBleloc();
  }

  async _loadRegistries() {
    const h = this._hass;
    try {
      const areas = await h.callWS({ type: "config/area_registry/list" });
      this._areas = Object.fromEntries(areas.map((a) => [a.area_id, a]));
    } catch (e) {
      this._areas = { ...(h.areas || {}) };
    }
    try {
      const floors = await h.callWS({ type: "config/floor_registry/list" });
      this._floors = Object.fromEntries(floors.map((f) => [f.floor_id, f]));
    } catch (e) {
      this._floors = { ...(h.floors || {}) };
    }
    if (this._view === "edit") this._renderSide();
  }

  async _subscribe() {
    try {
      this._unsub = await this._hass.connection.subscribeMessage(
        (ev) => this._onRemoteSave(ev.revision),
        { type: "digital_twin/subscribe" }
      );
    } catch (e) {
      /* older backend or no permission: live reload of layout is optional */
    }
  }

  /**
   * Devices located by BLE-Loc. Without BLE-Loc (unknown command) or on an error the
   * layer and its switch stay hidden; the next try is when the panel is opened again.
   */
  async _subscribeBleloc() {
    if (this._bleSub || !this._hass || !this.isConnected) return;
    const token = {};
    this._bleSub = token;
    const unsub = await subscribeBleloc(this._hass, (devices) => this._onBleloc(devices));
    if (this._bleSub !== token) {
      // Closed while subscribing.
      unsubscribeBleloc(unsub);
      return;
    }
    token.unsub = unsub;
    if (!!unsub !== this._bleOk) {
      this._bleOk = !!unsub;
      if (!unsub) this._bleRaw = [];
      this._renderHeader();
      this._renderOverlay();
      this._scheduleDraw();
      if (this._twin) this._twin.setBleloc(this._blePlaced());
    }
  }

  _unsubscribeBleloc() {
    const sub = this._bleSub;
    this._bleSub = null;
    if (sub?.unsub) unsubscribeBleloc(sub.unsub);
  }

  _onBleloc(devices) {
    this._bleRaw = devices;
    if (!this._config) return;
    const placed = this._blePlaced();
    // The 3D view keeps its objects up to date even while hidden.
    if (this._twin) this._twin.setBleloc(placed);
    if (this._view !== "plan" || !this._opts3d.bleloc) return;
    const level = this._level();
    const layer = this.$svg.querySelector(".dt-ble-layer");
    if (layer && level && !this._raf) {
      // Only the markers move; the rest of the plan is not redrawn.
      updateBlelocLayer(layer, bleDevicesOnStorey(placed, level, this._config.levels), 1 / this._viewport(level).s);
    } else {
      this._scheduleDraw();
    }
  }

  _blePlaced() {
    return this._bleOk && this._config ? placeBleDevices(this._bleRaw, this._config.levels) : [];
  }

  _setBleloc(on) {
    this._opts3d.bleloc = on;
    store.set("opts3d", this._opts3d);
    if (this._twin) this._twin.setOptions({ bleloc: on });
    this._renderHeader();
    this._scheduleDraw();
  }

  async _onRemoteSave(revision) {
    if (!this._config || revision === this._config.revision) return;
    if (this._dirty()) {
      this._banner(
        `The layout was changed on another device. <button class="btn small" data-action="reload">Load it</button> (discards your unsaved changes)`
      );
      return;
    }
    const data = await this._hass.callWS({ type: "digital_twin/get" });
    this._loadConfig(data, true);
  }

  _loadConfig(data, keepView = false) {
    this._config = normalizeConfig(data);
    this._savedJson = this._json();
    this._undo = [];
    this._redo = [];
    if (!this._config.levels.find((l) => l.id === this._levelId)) {
      const firstFloor = this._config.levels.find((l) => l.kind === "floor") || this._config.levels[0];
      this._levelId = firstFloor ? firstFloor.id : null;
    }
    if (!keepView) this._vp = {};
    if (this._view === "edit" && !this._canEdit()) this._view = "plan";
    this._banner("");
    this._renderAll();
  }

  _json() {
    return JSON.stringify({ settings: this._config.settings, levels: this._config.levels });
  }

  _dirty() {
    return !!this._config && this._json() !== this._savedJson;
  }

  _canEdit() {
    return !!this._hass?.user?.is_admin;
  }

  _level() {
    return this._config?.levels.find((l) => l.id === this._levelId) || null;
  }

  _selected() {
    return this._level()?.elements.find((e) => e.id === this._selectedId) || null;
  }

  _findElement(id) {
    for (const level of this._config?.levels || []) {
      const el = level.elements.find((e) => e.id === id);
      if (el) return { level, el };
    }
    return null;
  }

  // ------------------------------------------------------------------ hass updates

  _onHassChanged() {
    if (!this._config) return;
    this._renderEnergy();
    this._renderSky();
    if (this._view === "3d") {
      if (this._twin) this._twin.setHass(this._hass);
      return;
    }
    const sig = this._stateSignature();
    if (sig.length === (this._lastSig || []).length && sig.every((s, i) => s === this._lastSig[i])) return;
    this._lastSig = sig;
    this._scheduleDraw();
    const count = Object.keys(this._hass.states).length;
    if (this._view === "edit" && count !== this._dlCount) this._renderDatalists();
  }

  /** State objects that affect the current plan; HA replaces them on change. */
  _stateSignature() {
    const level = this._level();
    if (!level) return [];
    const h = this._hass;
    const ids = new Set(["sun.sun"]);
    const wx = weatherState(h, this._config.settings);
    if (wx) ids.add(wx.entity);
    const scan = (lvl) => {
      for (const el of lvl.elements) {
        for (const k of ["entity", "lock_entity", "cover_entity", "power_entity"]) if (el[k]) ids.add(el[k]);
        if (el.type === "room") {
          const s = roomSensors(h, el);
          for (const v of Object.values(s)) if (v) ids.add(v);
        }
      }
    };
    // The plan draws the whole storey.
    for (const l of storeyLevels(level, this._config.levels)) scan(l);
    return [...ids].map((id) => h.states[id]);
  }

  // ------------------------------------------------------------------ rendering

  _renderAll() {
    this._renderHeader();
    this._renderTools();
    this._renderSide();
    this._renderStage();
  }

  _renderHeader() {
    const levels = this._config?.levels || [];
    const v = this._view;
    const title = this._panel?.title || "Digital Twin";
    const tab = (id, label, icon) =>
      `<button class="tab ${v === id ? "active" : ""}" data-h="view" data-v="${id}" role="tab" aria-selected="${v === id}">${svgIcon(icon)}<span>${label}</span></button>`;
    let actions = "";
    if (v === "edit") {
      const dirty = this._dirty();
      actions = `
        ${iconButton('data-h="undo"', I.mdiUndo, "Undo", this._undo.length ? "" : "disabled")}
        ${iconButton('data-h="redo"', I.mdiRedo, "Redo", this._redo.length ? "" : "disabled")}
        ${iconButton('data-menu="more"', I.mdiDotsVertical, "More")}
        <button class="ha-btn ${dirty ? "filled" : "text"} onbar" data-h="save" ${dirty ? "" : "disabled"} title="${dirty ? "Save" : "Saved"}">${svgIcon(I.mdiContentSave)}<span class="lbl">${dirty ? "Save" : "Saved"}</span></button>`;
    } else if (levels.length) {
      // The plan switches the BLE-Loc layer here; 3D has the switch in its layer card.
      const ble = this._opts3d.bleloc;
      const bleBtn =
        v === "plan" && this._bleOk
          ? iconButton(`data-action="bleloc-toggle" aria-pressed="${ble}"`, ble ? I.mdiMapMarkerRadius : I.mdiMapMarkerOff, ble ? "Hide BLE-Loc devices" : "Show BLE-Loc devices")
          : "";
      actions = bleBtn + iconButton('data-menu="roommode"', I.mdiPaletteOutline, "Room colouring");
    }
    this.$toolbar.innerHTML = `
      <ha-menu-button></ha-menu-button>
      <div class="main-title">${esc(title)}</div>
      <nav class="tabs" role="tablist">
        ${tab("plan", "Plan", I.mdiFloorPlan)}
        ${tab("3d", "3D", I.mdiCubeOutline)}
        ${this._canEdit() ? tab("edit", "Edit", I.mdiPencilRuler) : ""}
      </nav>
      <div class="actions">${actions}</div>`;
    this._menuButton = this.$toolbar.querySelector("ha-menu-button");
    if (this._menuButton) {
      this._menuButton.hass = this._hass;
      this._menuButton.narrow = this._narrow;
    }
    // Level chips (not in 3D, where the level filter lives in the 3D panel).
    const showLevels = v !== "3d" && levels.length > 0;
    this.$levelbar.style.display = showLevels ? "" : "none";
    if (showLevels) {
      // The live plan has one chip per storey (garden and garage belong to the ground
      // floor); the editor keeps one chip per level, since you draw on one level.
      // One chip per storey: the garden and the garage belong to the ground floor. In the
      // editor, elements of every level of the storey can be selected; new ones go to the
      // fitting level (see _targetLevel).
      const chips = storeys(levels).map((st) => ({
        id: st.main.id,
        kind: st.main.kind,
        name: st.main.name,
        on: st.levels.some((l) => l.id === this._levelId),
      }));
      this.$levelbar.innerHTML = chips
        .map(
          (c) =>
            `<button class="chip ${c.on ? "selected" : ""}" data-h="level" data-v="${c.id}">${svgIcon(LEVEL_ICONS[c.kind] || I.mdiLayersOutline)}<span>${esc(c.name)}</span></button>`
        )
        .join("");
      const active = this.$levelbar.querySelector(".chip.selected");
      if (active) active.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }
  }

  _renderTools() {
    const show = this._view === "edit" && this._config?.levels.length;
    this.$tools.style.display = show ? "" : "none";
    if (!show) return;
    this.$tools.innerHTML = TOOLS.map((t) =>
      t === "-"
        ? `<div class="divider"></div>`
        : `<button data-h="tool" data-v="${t.id}" class="tool ${this._tool === t.id ? "active" : ""}" title="${t.label}" aria-pressed="${this._tool === t.id}">${svgIcon(t.icon)}<span>${t.label}</span></button>`
    ).join("");
  }

  _sectionTarget(scope) {
    if (scope === "level") return this._level();
    if (scope === "settings") return this._config.settings;
    return this._selected();
  }

  _renderSide() {
    const show = this._view === "edit" && this._config;
    this.$side.style.display = show ? "" : "none";
    if (!show) return;
    const level = this._level();
    const el = this._selected();
    const levels = this._config.levels;
    const sections = el && level ? elementSections(this, level, el) : level ? [...levelSections(this, level), ...settingsSections(this)] : [];
    this._sections = sections;
    this._formData = sections.map((sec) => sectionData(sec, this._sectionTarget(sec.scope)));
    const useHaForm = !!customElements.get("ha-form");
    let html = `<button class="sidetoggle" data-action="toggle-side">${svgIcon(this._sideOpen ? I.mdiChevronDown : I.mdiChevronUp)}${el ? "Properties" : "Levels and properties"}</button>`;
    if (!el) {
      html += `<div class="card">
        <div class="card-header"><span>Levels</span>${iconButton('data-menu="add-level"', I.mdiPlus, "Add level")}</div>
        <div class="list">${levels
          .map(
            (l, i) => `<div class="list-item ${l.id === this._levelId ? "selected" : ""}" data-level="${l.id}" role="button">
              ${svgIcon(LEVEL_ICONS[l.kind] || I.mdiLayersOutline, "lead")}
              <div class="li-text"><div class="primary">${esc(l.name)}</div><div class="secondary">${esc(LEVEL_KINDS[l.kind] || l.kind)} · ${l.elevation ?? 0} cm · ${l.elements.length} items</div></div>
              ${iconButton(`data-action="level-up" data-i="${i}"`, I.mdiChevronUp, "Move up", i === 0 ? "disabled" : "")}
              ${iconButton(`data-action="level-down" data-i="${i}"`, I.mdiChevronDown, "Move down", i === levels.length - 1 ? "disabled" : "")}
            </div>`
          )
          .join("")}</div>
        ${levels.length ? "" : `<div class="card-content muted">No levels yet. Add one or import your Home Assistant floors.</div>`}
      </div>`;
    }
    sections.forEach((sec, i) => {
      html += `<div class="card">
        <div class="card-header"><span>${esc(sec.title)}</span>${sec.closable ? iconButton('data-action="deselect"', I.mdiClose, "Close") : ""}</div>
        <div class="card-content">
          <div class="form" data-sec="${i}">${useHaForm ? "" : renderFallbackForm(sec, this._formData[i], this, i)}</div>
          ${sec.note ? `<p class="note">${esc(sec.note)}</p>` : ""}
        </div>
        ${
          sec.actions?.length
            ? `<div class="card-actions">${sec.actions
                .map((a) => `<button class="ha-btn ${a.danger ? "text danger" : "text"}" data-action="${a.id}">${a.icon ? svgIcon(a.icon) : ""}${esc(a.label)}</button>`)
                .join("")}</div>`
            : ""
        }
      </div>`;
    });
    const scroll = this.$side.scrollTop;
    this.$side.innerHTML = html;
    this.$side.classList.toggle("open", this._sideOpen);
    if (useHaForm) {
      this.$side.querySelectorAll(".form[data-sec]").forEach((holder) => {
        const i = parseInt(holder.dataset.sec, 10);
        const form = document.createElement("ha-form");
        form.hass = this._hass;
        form.schema = sections[i].schema;
        form.data = this._formData[i];
        form.computeLabel = (item) => item.label;
        form.computeHelper = (item) => item.helper || "";
        form.addEventListener("value-changed", (ev) => {
          ev.stopPropagation();
          this._formChanged(i, ev.detail.value, form);
        });
        holder.appendChild(form);
      });
    } else {
      this._ensureHaForm();
    }
    this.$side.scrollTop = scroll;
  }

  /** Load Home Assistant's ha-form, which the frontend only loads on demand. */
  async _ensureHaForm() {
    if (this._haFormTried || customElements.get("ha-form")) return;
    this._haFormTried = true;
    try {
      const helpers = await window.loadCardHelpers?.();
      if (!helpers) return;
      const card = await helpers.createCardElement({ type: "tile", entity: "sun.sun" });
      if (card?.constructor?.getConfigElement) await card.constructor.getConfigElement();
      await Promise.race([customElements.whenDefined("ha-form"), new Promise((r) => setTimeout(r, 4000))]);
      if (customElements.get("ha-form") && this._view === "edit") this._renderSide();
    } catch (err) {
      // Plain inputs keep working without ha-form.
    }
  }

  _formChanged(i, value, form) {
    const sec = this._sections?.[i];
    if (!sec) return;
    const old = this._formData[i] || {};
    const changed = sec.schema.filter((item) => JSON.stringify(value[item.name]) !== JSON.stringify(old[item.name]));
    if (!changed.length) return;
    this._formData[i] = value;
    if (form) form.data = value;
    for (const item of changed) this._applyValue(sec.scope, item, value[item.name]);
    if (changed.some((item) => STRUCTURAL.has(item.name)) && !changed.some((item) => item.selector.text)) this._renderSide();
  }

  _applyValue(scope, item, raw) {
    const target = this._sectionTarget(scope);
    if (!target) return;
    const value = fromForm(item, raw);
    if (value === undefined) return; // e.g. "11'" while still typing an imperial length
    const key = `${scope}:${target.id || "settings"}:${item.name}`;
    // Typing produces many changes: keep one undo step per field and burst.
    const now = Date.now();
    const coalesce = this._lastEdit && this._lastEdit.key === key && now - this._lastEdit.t < 1500;
    this._lastEdit = { key, t: now };
    if (!coalesce) this._checkpoint();
    const level = this._level();
    if (item.name === "_length") {
      if (target.type === "wall" && value > 0) {
        const len = dist([target.x1, target.y1], [target.x2, target.y2]) || 1;
        const k = value / len;
        const old = [target.x2, target.y2];
        target.x2 = target.x1 + (target.x2 - target.x1) * k;
        target.y2 = target.y1 + (target.y2 - target.y1) * k;
        this._moveConnected(level, target.id, old, [target.x2, target.y2]);
      }
    } else if (item.selector.boolean) {
      setPath(target, item.name, !!raw);
    } else {
      setPath(target, item.name, value);
    }
    this._afterChange();
  }

  _renderDatalists() {
    this._dlCount = Object.keys(this._hass?.states || {}).length;
    this.$dls.innerHTML = entityDatalists(this._hass);
  }

  _renderStage() {
    const v = this._view;
    const has = !!this._config?.levels.length;
    this.$stage.classList.toggle("tool-draw", v === "edit" && this._tool !== "select");
    this.$stage.classList.toggle("tool-select", v !== "edit" || this._tool === "select");
    this.$svg.style.display = v === "3d" || !has ? "none" : "";
    this.$host3d.style.display = v === "3d" && has ? "" : "none";
    if (v === "edit" && !this.$dls.innerHTML) this._renderDatalists();
    if (v === "3d" && has) this._show3d();
    else if (this._twin) this._twin.stop();
    if (v !== "3d") this._scheduleDraw();
    this._renderOverlay();
    this._renderEnergy();
    this._renderSky();
  }

  _renderOverlay() {
    const v = this._view;
    const cfg = this._config;
    let html = "";
    if (!cfg) {
      html = `<div class="empty"><div class="card empty-card"><div class="spinner"></div></div></div>`;
    } else if (!cfg.levels.length) {
      html = this._canEdit()
        ? `<div class="empty"><div class="card empty-card">
            ${svgIcon(I.mdiFloorPlan, "hero")}
            <h1>Draw your home</h1>
            <p>Draw floors, roof, garage and garden, place your devices and see your home live in 2D and 3D.</p>
            <div class="empty-actions">
              <button class="ha-btn filled" data-action="first-level">${svgIcon(I.mdiPlus)}Start with an empty floor</button>
              <button class="ha-btn outlined" data-action="import-floors">${svgIcon(I.mdiHomeImportOutline)}Use my Home Assistant floors</button>
              <button class="ha-btn text" data-action="demo">Load the demo house</button>
            </div></div></div>`
        : `<div class="empty"><div class="card empty-card">${svgIcon(I.mdiFloorPlan, "hero")}<h1>No floor plan yet</h1><p>An administrator has to draw the house first.</p></div></div>`;
    } else if (v === "edit") {
      html = this._toolOptionsHtml() + `<div class="hintbar">${esc(HINTS[this._tool] || "")}</div>` + this._fabHtml();
    } else if (v === "plan") {
      html = this._fabHtml();
    } else if (v === "3d") {
      const o = this._opts3d;
      // One choice per storey: levels at the same height (garden, ground floor, garage) belong together.
      const focusOpts = [`<option value="">All levels</option>`]
        .concat(
          storeys(cfg.levels.filter((l) => l.show_in_3d !== false)).map((st) => {
            const sel = st.levels.some((l) => l.id === o.focusId) ? "selected" : "";
            return `<option value="${st.main.id}" ${sel}>Up to ${esc(st.main.name)}</option>`;
          })
        )
        .join("");
      html = `<div class="card panel3d">
          <label class="fld"><span class="flabel">Show</span><select data-o3="focusId">${focusOpts}</select></label>
          <label class="slider"><span>Explode</span><input type="range" min="0" max="400" step="10" value="${o.explode}" data-o3="explode"></label>
          <label class="slider"><span>Height cut</span><input type="range" min="0" max="1" step="0.01" value="${o.cut ?? 1}" data-o3="cut"></label>
          ${this._switch("showRoof", "Roof", o.showRoof)}
          ${this._switch("labels", "Labels", o.labels)}
          ${this._switch("underground", "Underground lines", o.underground)}
          ${this._bleOk ? this._switch("bleloc", "BLE-Loc devices", o.bleloc) : ""}
        </div>
        <div class="fab">${iconButton('data-action="copy-card"', I.mdiContentCopy, "Copy this view as a dashboard card")}${iconButton('data-action="reset-camera"', I.mdiRestore, "Reset camera")}</div>`;
      if (this._error3d) {
        html += `<div class="empty"><div class="card empty-card">${svgIcon(I.mdiAlertCircleOutline, "hero")}<h1>3D is not available</h1><p>${esc(this._error3d)}</p></div></div>`;
      }
    }
    this.$overlay.innerHTML = html;
    this.$overlay.querySelectorAll("ha-switch[data-o3]").forEach((sw) => {
      sw.checked = !!this._opts3d[sw.dataset.o3];
    });
  }

  /** ha-switch when Home Assistant provides it, a styled checkbox otherwise. */
  _switch(key, label, checked) {
    const control = customElements.get("ha-switch")
      ? `<ha-switch data-o3="${key}"></ha-switch>`
      : `<input type="checkbox" class="switch" data-o3="${key}" ${checked ? "checked" : ""}>`;
    return `<label class="switchrow"><span>${esc(label)}</span>${control}</label>`;
  }

  /** Energy summary card for the live views (configured in Edit → Site settings). */
  _renderEnergy() {
    if (!this.$energy) return;
    const e = this._config?.settings?.energy || {};
    const h = this._hass;
    const rows = [];
    if (this._view !== "edit" && this._config?.levels.length) {
      const pw = (eid) => powerWatts(h, eid);
      if (e.solar_power) rows.push([I.mdiSolarPower, "Solar", formatValue(pw(e.solar_power), "W"), "var(--energy-solar-color, #ff9800)"]);
      if (e.grid_power) {
        let v = pw(e.grid_power);
        if (v != null && e.grid_invert) v = -v;
        const exp = v != null && v < 0;
        rows.push([
          exp ? I.mdiTransmissionTowerExport : I.mdiTransmissionTowerImport,
          exp ? "Grid export" : "Grid import",
          formatValue(v == null ? null : Math.abs(v), "W"),
          exp ? "var(--energy-grid-return-color, #8353d1)" : "var(--energy-grid-consumption-color, #488fc2)",
        ]);
      }
      if (e.battery_soc || e.battery_power) {
        const soc = numericState(h, e.battery_soc);
        let v = e.battery_power ? pw(e.battery_power) : null;
        if (v != null && e.battery_invert) v = -v;
        const bits = [];
        if (soc != null) bits.push(`${Math.round(soc)} %`);
        if (v != null && Math.abs(v) > 5) bits.push(`${v > 0 ? "+" : "−"}${formatValue(Math.abs(v), "W")}`);
        rows.push([v > 5 ? I.mdiBatteryArrowUp : v < -5 ? I.mdiBatteryArrowDown : I.mdiBatteryHigh, "Battery", bits.join(" · "), v < -5 ? "var(--energy-battery-out-color, #4db6ac)" : "var(--energy-battery-in-color, #f06292)"]);
      }
      if (e.home_power) rows.push([I.mdiHomeLightningBolt, "Home", formatValue(pw(e.home_power), "W"), "var(--primary-color)"]);
      if (e.gas_flow) rows.push([I.mdiMeterGas, "Gas", stateText(h, e.gas_flow), "var(--energy-gas-color, #8e021b)"]);
      if (e.water_flow) rows.push([I.mdiWaterPump, "Water", stateText(h, e.water_flow), "var(--energy-water-color, #00bcd4)"]);
    }
    this.$energy.innerHTML = rows.length
      ? `<div class="card energy">${rows
          .map(([icon, label, value, color]) => `<div class="erow" style="--ec:${color}">${svgIcon(icon)}<span class="elabel">${label}</span><span class="evalue">${esc(value || "–")}</span></div>`)
          .join("")}</div>`
      : "";
  }

  /** Sun and moon, recomputed at most once a minute or when sun.sun changes. */
  _skyNow() {
    const sunState = this._hass?.states?.["sun.sun"];
    if (!this._sky || this._sky.sunState !== sunState || Date.now() - this._sky.t > 60000) {
      this._sky = { ...skyState(this._hass), sunState, t: Date.now() };
    }
    return this._sky;
  }

  /** Top-right: room colour legend, weather, and a sky compass with sun and moon. */
  _renderSky() {
    if (!this.$sky) return;
    const live = this._view !== "edit" && this._config?.levels.length;
    const wx = this._config && this._config.settings.weather_fx !== false ? weatherState(this._hass, this._config.settings) : null;
    this._weather = wx;
    this._renderWeatherFx(live && this._view === "plan" ? wx : null);
    if (!live) {
      this.$sky.innerHTML = "";
      return;
    }
    const sky = this._skyNow();
    const north = this._config.settings.north || 0;
    const pos = (az, el, rim = 40) => {
      const a = ((az - north) * Math.PI) / 180;
      const d = rim * (1 - Math.max(0, el) / 90);
      return [Math.sin(a) * d, -Math.cos(a) * d];
    };
    let marks = "";
    const n = pos(0, 0, 45);
    marks += `<text class="north" x="${n[0].toFixed(1)}" y="${n[1].toFixed(1)}">N</text>`;
    if (sky.moon) {
      const [x, y] = pos(sky.moon.azimuth, sky.moon.elevation);
      const below = sky.moon.elevation < 0 ? " below" : "";
      marks += `<g class="${below}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><circle class="moon-dark" r="6"/><path class="moon-lit" d="${moonPhasePath(sky.moon.phase, 6)}"/></g>`;
    }
    if (sky.sun) {
      const [x, y] = pos(sky.sun.azimuth, sky.sun.elevation);
      marks += `<circle class="sun${sky.sun.elevation < 0 ? " below" : ""}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6.5"/>`;
    }
    const bits = [];
    if (sky.sun) bits.push(`☀ ${Math.round(sky.sun.elevation)}°`);
    if (sky.moon) bits.push(`☾ ${Math.round(sky.moon.fraction * 100)} %`);
    const unit = wx?.unit || "";
    const wxHtml = wx
      ? `<div class="wx"><div class="wx-main">${svgIcon(wx.icon)}${wx.temperature != null ? `${Math.round(wx.temperature)} ${esc(unit)}` : ""}</div><div class="wx-sub">${esc(wx.label)}${wx.wind >= 1 ? ` · ${isImperial(this._hass, this._config.settings) ? `${Math.round(wx.wind * 2.237)} mph` : `${Math.round(wx.wind * 3.6)} km/h`}` : ""}</div><div class="wx-sub">${bits.join(" · ")}</div></div>`
      : `<div class="wx"><div class="wx-sub">${bits.join("<br>")}</div></div>`;
    const compass =
      sky.sun || sky.moon
        ? `<svg class="compass" viewBox="-50 -50 100 100" aria-label="Sun and moon"><circle class="ring" r="40"/><circle class="ring mid" r="20"/>${marks}</svg>`
        : "";
    const card = wx || compass ? `<div class="card sky">${wxHtml}${compass}</div>` : "";
    this.$sky.innerHTML = this._legendHtml() + card;
  }

  _renderWeatherFx(wx) {
    const key = wx ? `${wx.condition}|${Math.round(wx.wind)}|${wx.windTo}|${this._config?.settings?.north || 0}` : "";
    if (key === this._wxKey) return;
    this._wxKey = key;
    if (!wx) {
      this.$wx.innerHTML = "";
      return;
    }
    const north = this._config.settings.north || 0;
    const slant = -Math.sin(((wx.windTo - north) * Math.PI) / 180) * Math.min(30, wx.wind * 2);
    const rot = `transform:rotate(${slant.toFixed(1)}deg)`;
    let html = "";
    // No cloud layer over the plan: seen from above it would cover the house (and
    // browsers render its soft gradients with visible grain). Cloud cover shows in the
    // weather card and in weaker shadows.
    if (wx.fog) html += `<div class="wx-fog" style="opacity:${wx.fog.toFixed(2)}"></div>`;
    if (wx.rain) {
      html += `<div class="wx-rain" style="${rot};opacity:${Math.min(1, 0.4 + wx.rain * 0.6).toFixed(2)}"></div>`;
      if (wx.rain >= 0.8) html += `<div class="wx-rain slow" style="${rot}"></div>`;
    }
    if (wx.snow) html += `<div class="wx-snow" style="${rot}"></div><div class="wx-snow slow" style="${rot}"></div>`;
    if (wx.hail) html += `<div class="wx-hail" style="${rot}"></div>`;
    if (wx.lightning) html += `<div class="wx-flash"></div>`;
    this.$wx.style.setProperty("--rain-tile", RAIN_TILE);
    this.$wx.style.setProperty("--snow-tile", SNOW_TILE);
    this.$wx.style.setProperty("--hail-tile", HAIL_TILE);
    this.$wx.innerHTML = html;
  }

  _fabHtml() {
    return `<div class="fab">
      ${iconButton('data-action="zoom-in"', I.mdiPlus, "Zoom in")}
      ${iconButton('data-action="zoom-out"', I.mdiMinus, "Zoom out")}
      ${iconButton('data-action="fit"', I.mdiFitToScreenOutline, "Fit to screen")}
    </div>`;
  }

  _legendHtml() {
    const s = this._config.settings;
    if (this._roomMode === "temperature") {
      return `<div class="legend">Temperature<div class="bar" style="background:linear-gradient(90deg,#3b82f6,#22c5c2,#4ade80,#facc15,#ef4444)"></div><div class="ends"><span>${s.temp_min}°</span><span>${s.temp_max}°</span></div></div>`;
    }
    if (this._roomMode === "humidity") {
      return `<div class="legend">Humidity<div class="bar" style="background:linear-gradient(90deg,#d97706,#facc15,#4ade80,#38bdf8,#2563eb)"></div><div class="ends"><span>${s.humidity_min}%</span><span>${s.humidity_max}%</span></div></div>`;
    }
    return "";
  }

  _toolOptionsHtml() {
    const t = this._tool;
    const o = this._toolOpts;
    let inner = "";
    if (t === "wall") {
      inner = `Thickness <input type="number" data-to="thickness" value="${o.thickness}" min="1" step="1"> cm`;
    } else if (t === "rect") {
      inner = `<label><input type="checkbox" data-to="rectWalls" ${o.rectWalls ? "checked" : ""}> Add walls</label> · wall <input type="number" data-to="thickness" value="${o.thickness}" min="1"> cm`;
    } else if (t === "shape") {
      inner = `<select data-to="shapeKind">${Object.entries(SHAPE_KINDS)
        .map(([k, l]) => `<option value="${k}" ${o.shapeKind === k ? "selected" : ""}>${l}</option>`)
        .join("")}</select>
        <select data-to="shapeMode"><option value="rect" ${o.shapeMode === "rect" ? "selected" : ""}>Rectangle</option><option value="poly" ${o.shapeMode === "poly" ? "selected" : ""}>Polygon</option></select>`;
    } else if (t === "roof") {
      inner = `<select data-to="roofStyle">${Object.entries(ROOF_STYLES)
        .map(([k, l]) => `<option value="${k}" ${(o.roofStyle || "gable") === k ? "selected" : ""}>${l}</option>`)
        .join("")}</select>
        <select data-to="roofMode"><option value="rect" ${o.roofMode === "rect" ? "selected" : ""}>Rectangle</option><option value="poly" ${o.roofMode === "poly" ? "selected" : ""}>Polygon</option></select>`;
    }
    if (t === "pv") {
      inner = `<select data-to="pvMode"><option value="rect" ${o.pvMode !== "poly" ? "selected" : ""}>Rectangle</option><option value="poly" ${o.pvMode === "poly" ? "selected" : ""}>Polygon</option></select>`;
    } else if (t === "line") {
      inner = `<select data-to="lineKind">${Object.entries(LINE_KINDS)
        .map(([k, v]) => `<option value="${k}" ${(o.lineKind || "electricity") === k ? "selected" : ""}>${v.label}</option>`)
        .join("")}</select>`;
    }
    return inner ? `<div class="toolopts">${inner}</div>` : "";
  }

  _scheduleDraw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = null;
      this._drawPlan();
    });
  }

  /** The view is shared by the levels of a storey, so switching between them does not jump. */
  _vpKey(level) {
    return storeys(this._config.levels).find((st) => st.levels.includes(level))?.main.id || level.id;
  }

  _viewport(level) {
    if (!this._vp[this._vpKey(level)]) this._fit(level);
    return this._vp[this._vpKey(level)];
  }

  _fit(level = this._level()) {
    if (!level) return;
    const rect = this.$stage.getBoundingClientRect();
    const w = rect.width || 800;
    const h = rect.height || 600;
    const b = levelBounds(level, this._config.levels);
    const bw = Math.max(200, b.maxX - b.minX);
    const bh = Math.max(200, b.maxY - b.minY);
    const pad = 50;
    const s = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh);
    this._vp[this._vpKey(level)] = {
      s,
      x: (w - bw * s) / 2 - b.minX * s,
      y: (h - bh * s) / 2 - b.minY * s,
    };
  }

  _drawPlan() {
    const level = this._level();
    if (!level || this._view === "3d") {
      if (!level) this.$svg.innerHTML = "";
      return;
    }
    const rect = this.$stage.getBoundingClientRect();
    if (!rect.width) return;
    const vp = this._viewport(level);
    const view = {
      minX: -vp.x / vp.s,
      minY: -vp.y / vp.s,
      maxX: (rect.width - vp.x) / vp.s,
      maxY: (rect.height - vp.y) / vp.s,
    };
    const live = this._view !== "edit";
    const night = live && stateOf(this._hass, "sun.sun")?.state === "below_horizon";
    this.$stage.classList.toggle("night", !!night);
    const next = new Map();
    const body = renderPlan({
      level,
      levels: this._config.levels,
      hass: this._hass,
      settings: this._config.settings,
      mode: live ? "live" : "edit",
      px: 1 / vp.s,
      roomMode: this._roomMode,
      night,
      selectedId: live ? null : this._selectedId,
      draft: this._draft,
      preview: this._preview,
      snapPoint: this._snapPoint,
      view,
      prev: this._prevAnim,
      next,
      areas: this._areas,
      imperial: isImperial(this._hass, this._config.settings),
      sun: live ? this._skyNow().sun : null,
      weather: live ? this._weather : null,
      bleloc: live && this._bleOk && this._opts3d.bleloc ? bleDevicesOnStorey(this._blePlaced(), level, this._config.levels) : null,
    });
    this._prevAnim = next;
    this.$svg.innerHTML = `<defs>${STATIC_DEFS}</defs><g transform="translate(${vp.x},${vp.y}) scale(${vp.s})">${body}</g>`;
    this._declutter();
  }

  /**
   * Hide floating labels and values that would overlap. Higher data-lbl wins
   * (room names 3, PV 2, values 1); values also give way to device markers.
   */
  _declutter() {
    const labels = [...this.$svg.querySelectorAll("[data-lbl]")];
    if (!labels.length) return;
    const markers = [...this.$svg.querySelectorAll(".dt-dev-bg")].map((c) => ({ c, r: c.getBoundingClientRect() }));
    const items = labels
      .map((el, i) => ({ el, i, prio: Number(el.dataset.lbl) || 1, r: el.getBoundingClientRect() }))
      .sort((a, b) => b.prio - a.prio || a.i - b.i);
    const pad = 2;
    const hit = (a, b) => a.left < b.right + pad && a.right + pad > b.left && a.top < b.bottom + pad && a.bottom + pad > b.top;
    const placed = [];
    for (const it of items) {
      if (!it.r.width) continue;
      const own = it.el.closest(".dt-dev")?.querySelector(".dt-dev-bg");
      const blocked =
        placed.some((r) => hit(it.r, r)) || (it.prio < 3 && markers.some((m) => m.c !== own && hit(it.r, m.r)));
      if (blocked) it.el.style.display = "none";
      else placed.push(it.r);
    }
  }

  async _show3d() {
    this._error3d = null;
    try {
      if (!this._twin) {
        const mod = await import("./render3d.js");
        this._twin = new mod.Twin3D(this.$host3d, {
          onTap: (id, o) => this._tap(id, o.long),
          onMoreInfo: (entityId) => this._moreInfo(entityId),
        });
      }
      if (this._view !== "3d") return;
      this._twin.setOptions({ ...this._opts3d, roomMode: this._roomMode });
      this._twin.setConfig(this._config);
      this._twin.setHass(this._hass);
      this._twin.setBleloc(this._blePlaced());
      this._twin.resize();
      this._twin.start();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("digital-twin 3D", err);
      this._error3d = err.message || String(err);
      this._renderOverlay();
    }
  }

  // ------------------------------------------------------------------ UI events

  _onClick(e) {
    const t = e.target.closest("[data-h],[data-action],[data-level],[data-menu]");
    if (!t || t.disabled) return;
    if (t.dataset.menu) return this._openNamedMenu(t.dataset.menu, t);
    const h = t.dataset.h;
    const a = t.dataset.action;
    if (h === "view") return this._setView(t.dataset.v);
    if (h === "level") return this._setLevel(t.dataset.v);
    if (h === "tool") return this._setTool(t.dataset.v);
    if (h === "undo") return this._undoStep();
    if (h === "redo") return this._redoStep();
    if (h === "save") return this._save();
    if (a) return this._action(a, t);
    if (t.dataset.level && !e.target.closest("button")) this._setLevel(t.dataset.level);
    return undefined;
  }

  _openNamedMenu(name, anchor) {
    if (name === "roommode") {
      return this._openMenu(
        anchor,
        Object.entries(ROOM_MODES).map(([k, label]) => ({
          label,
          checked: this._roomMode === k,
          run: () => {
            this._roomMode = k;
            store.set("roomMode", k);
            if (this._twin) this._twin.setOptions({ roomMode: k });
            this._renderSky();
            this._scheduleDraw();
          },
        }))
      );
    }
    if (name === "more") {
      return this._openMenu(anchor, [
        { label: "Import Home Assistant floors", icon: I.mdiHomeImportOutline, run: () => this._menu("floors") },
        { label: "Load demo house", icon: I.mdiHomeOutline, run: () => this._menu("demo") },
        { label: "Export layout", icon: I.mdiDownload, run: () => this._menu("export") },
        { label: "Import layout", icon: I.mdiUpload, run: () => this._menu("import") },
        { label: "Discard changes", icon: I.mdiCancel, danger: true, run: () => this._menu("revert") },
      ]);
    }
    if (name === "add-level") {
      return this._openMenu(
        anchor,
        Object.entries(LEVEL_KINDS).map(([k, label]) => ({ label, icon: LEVEL_ICONS[k], run: () => this._addLevel(k) }))
      );
    }
    return undefined;
  }

  _openMenu(anchor, items) {
    this._closeMenu();
    const r = anchor.getBoundingClientRect();
    const host = this.$root.getBoundingClientRect();
    const menu = document.createElement("div");
    menu.className = "menu";
    menu.setAttribute("role", "menu");
    menu.innerHTML = items
      .map(
        (it, i) =>
          `<button class="menu-item ${it.danger ? "danger" : ""}" role="menuitem" data-mi="${i}">${it.icon ? svgIcon(it.icon) : `<span class="mdi"></span>`}<span class="grow">${esc(it.label)}</span>${it.checked ? svgIcon(I.mdiCheck, "check") : ""}</button>`
      )
      .join("");
    this.$root.appendChild(menu);
    const w = menu.offsetWidth;
    const left = Math.max(8, Math.min(r.right - host.left - w, host.width - w - 8));
    menu.style.left = `${left}px`;
    menu.style.top = `${r.bottom - host.top + 4}px`;
    menu.addEventListener("click", (e) => {
      const b = e.target.closest("[data-mi]");
      if (!b) return;
      this._closeMenu();
      items[parseInt(b.dataset.mi, 10)].run();
    });
    this._menuEl = menu;
    this._menuOutside = (e) => {
      if (!e.composedPath().includes(menu)) this._closeMenu();
    };
    setTimeout(() => window.addEventListener("pointerdown", this._menuOutside, true));
  }

  _closeMenu() {
    if (this._menuEl) this._menuEl.remove();
    this._menuEl = null;
    if (this._menuOutside) window.removeEventListener("pointerdown", this._menuOutside, true);
    this._menuOutside = null;
  }

  /** Confirmation dialog styled like Home Assistant's. Resolves true/false. */
  _confirm({ title, text, confirm = "OK", destructive = false }) {
    return new Promise((resolve) => {
      const scrim = document.createElement("div");
      scrim.className = "dialog-scrim";
      scrim.innerHTML = `<div class="dialog" role="alertdialog" aria-modal="true">
        <h2>${esc(title)}</h2><p>${esc(text)}</p>
        <div class="dialog-actions"><button class="ha-btn text" data-r="0">Cancel</button><button class="ha-btn ${destructive ? "filled danger" : "filled"}" data-r="1">${esc(confirm)}</button></div>
      </div>`;
      const done = (v) => {
        scrim.remove();
        resolve(v);
      };
      scrim.addEventListener("click", (e) => {
        const b = e.target.closest("[data-r]");
        if (b) done(b.dataset.r === "1");
        else if (e.target === scrim) done(false);
      });
      this.$root.appendChild(scrim);
      scrim.querySelector('[data-r="1"]').focus();
    });
  }

  _onInput(e) {
    const t = e.target;
    if (t.dataset.o3 && t.type === "range") {
      this._opts3d[t.dataset.o3] = parseFloat(t.value);
      store.set("opts3d", this._opts3d);
      // Moving a slider rebuilds the scene; at most ~12 times per second.
      if (this._twin && !this._o3Timer) {
        this._o3Timer = setTimeout(() => {
          this._o3Timer = null;
          this._twin.setOptions(this._opts3d);
        }, 80);
      }
    }
  }

  _onChange(e) {
    const t = e.target;
    const h = t.dataset.h;
    if (h === "level-select") return this._setLevel(t.value);
    if (h === "roommode") {
      this._roomMode = t.value;
      store.set("roomMode", t.value);
      if (this._twin) this._twin.setOptions({ roomMode: t.value });
      this._renderOverlay();
      return this._scheduleDraw();
    }
    if (h === "menu") {
      const v = t.value;
      t.value = "";
      return this._menu(v);
    }
    if (h === "add-level") {
      const kind = t.value;
      t.value = "";
      if (kind) this._addLevel(kind);
      return;
    }
    if (t.dataset.o3) {
      const k = t.dataset.o3;
      this._opts3d[k] = t.tagName === "HA-SWITCH" || t.type === "checkbox" ? t.checked : t.type === "range" ? parseFloat(t.value) : t.value || null;
      store.set("opts3d", this._opts3d);
      if (this._twin) this._twin.setOptions(this._opts3d);
      return;
    }
    if (t.dataset.to) {
      const k = t.dataset.to;
      this._toolOpts[k] = t.type === "checkbox" ? t.checked : t.type === "number" ? parseFloat(t.value) || 1 : t.value;
      store.set("toolOpts", this._toolOpts);
      this._draft = null;
      return this._scheduleDraw();
    }
    if (t.dataset.sec !== undefined && t.dataset.name) {
      const i = parseInt(t.dataset.sec, 10);
      const item = this._sections?.[i]?.schema.find((x) => x.name === t.dataset.name);
      if (!item) return;
      const value = { ...this._formData[i], [item.name]: fallbackValue(item, t) };
      if (value[item.name] === undefined) delete value[item.name];
      this._formChanged(i, value, null);
      if (item.selector.select || item.selector.boolean || item.selector.area || item.selector.floor) this._renderSide();
    }
  }

  _action(a, t) {
    const level = this._level();
    const el = this._selected();
    switch (a) {
      case "delete":
        return this._deleteSelected();
      case "dup":
        return this._duplicate();
      case "front":
      case "back":
        if (!el) return;
        return this._mutate(() => {
          level.elements = level.elements.filter((x) => x !== el);
          if (a === "front") level.elements.push(el);
          else level.elements.unshift(el);
        });
      case "deselect":
        return this._select(null);
      case "clear": {
        const target = t.dataset.scope === "level" ? level : el;
        this._mutate(() => setPath(target, t.dataset.path, null));
        return this._renderSide();
      }
      case "level-up":
      case "level-down": {
        const i = parseInt(t.dataset.i, 10);
        const j = a === "level-up" ? i - 1 : i + 1;
        const ls = this._config.levels;
        if (j < 0 || j >= ls.length) return;
        this._mutate(() => ([ls[i], ls[j]] = [ls[j], ls[i]]));
        this._renderHeader();
        return this._renderSide();
      }
      case "del-level":
        if (!level) return undefined;
        return this._confirm({
          title: "Delete level?",
          text: `“${level.name}” and everything drawn on it will be removed. You can undo this until you save.`,
          confirm: "Delete",
          destructive: true,
        }).then((ok) => {
          if (!ok) return;
          this._mutate(() => {
            this._config.levels = this._config.levels.filter((l) => l !== level);
            for (const l of this._config.levels) if (l.underlay === level.id) l.underlay = null;
          });
          this._levelId = this._config.levels[0]?.id || null;
          this._renderAll();
        });
      case "dup-level": {
        const copy = clone(level);
        const map = new Map();
        copy.id = uid("lvl");
        copy.name = `${level.name} (copy)`;
        copy.elevation = (level.elevation || 0) + (level.height || 260) + 30;
        copy.floor_id = null;
        for (const e of copy.elements) {
          const nid = uid(e.type);
          map.set(e.id, nid);
          e.id = nid;
        }
        for (const e of copy.elements) if (e.wall) e.wall = map.get(e.wall);
        this._mutate(() => this._config.levels.push(copy));
        return this._setLevel(copy.id);
      }
      case "rooms-from-areas":
        return this._roomsFromAreas();
      case "walls-around":
        return this._wallsAround(el);
      case "area-devices":
        return this._placeAreaDevices(el);
      case "sync-area":
        return this._syncArea(el);
      case "first-level":
        return this._addLevel("floor");
      case "import-floors":
        return this._menu("floors");
      case "demo":
        return this._menu("demo");
      case "zoom-in":
      case "zoom-out": {
        const r = this.$stage.getBoundingClientRect();
        return this._zoomAt(r.width / 2, r.height / 2, a === "zoom-in" ? 1.3 : 1 / 1.3);
      }
      case "fit":
        this._fit();
        return this._scheduleDraw();
      case "reset-camera":
        return this._twin && this._twin.resetCamera();
      case "copy-card":
        return this._copyCard();
      case "reload":
        return this._hass.callWS({ type: "digital_twin/get" }).then((d) => this._loadConfig(d, true));
      case "toggle-side":
        this._sideOpen = !this._sideOpen;
        return this._renderSide();
      case "bleloc-toggle":
        return this._setBleloc(!this._opts3d.bleloc);
      default:
        return undefined;
    }
  }

  _setView(v) {
    if (v === "edit" && !this._canEdit()) return;
    this._view = v;
    store.set("view", v);
    this._draft = null;
    this._drag = null;
    this._preview = null;
    if (v !== "edit") this._selectedId = null;
    this._renderAll();
  }

  _setLevel(id) {
    this._levelId = id;
    store.set("level", id);
    this._selectedId = null;
    this._draft = null;
    this._lastSig = null;
    this._prevAnim = new Map();
    this._renderHeader();
    this._renderSide();
    this._renderStage();
  }

  _setTool(id) {
    this._tool = id;
    this._draft = null;
    this._preview = null;
    if (id !== "select") this._selectedId = null;
    this._renderTools();
    this._renderSide();
    this._renderStage();
  }

  _select(id) {
    if (this._selectedId === id) return;
    this._selectedId = id;
    if (id && this._narrow) this._sideOpen = true;
    this._renderSide();
    this._scheduleDraw();
  }

  /** Copy the current 3D view as YAML for a Digital Twin dashboard card. */
  async _copyCard() {
    if (!this._twin) return;
    const o = this._opts3d;
    const cam = this._twin.cameraState();
    const focus = this._config.levels.find((l) => l.id === o.focusId);
    const lines = ["type: custom:digital-twin-card", "view: 3d"];
    if (focus) lines.push(`level: ${JSON.stringify(focus.name)}`);
    if (!o.showRoof) lines.push("roof: false");
    if ((o.cut ?? 1) < 1) lines.push(`cut: ${o.cut}`);
    if (o.explode) lines.push(`explode: ${o.explode}`);
    if (!o.labels) lines.push("labels: false");
    if (this._bleOk && !o.bleloc) lines.push("bleloc: false");
    lines.push("camera:", `  position: [${cam.position.join(", ")}]`, `  target: [${cam.target.join(", ")}]`);
    const text = lines.join("\n") + "\n";
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (e) {
      // Without a secure context (plain http) the clipboard API is missing.
      const ta = document.createElement("textarea");
      ta.value = text;
      this.shadowRoot.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand("copy");
      } catch (e2) {
        ok = false;
      }
      ta.remove();
    }
    this._toast(ok ? "Card copied. In a dashboard: add a Manual card and paste it." : `Copy this into a Manual card: ${text}`);
  }

  _toast(message) {
    // Home Assistant shows this as its standard snackbar.
    this.dispatchEvent(new CustomEvent("hass-notification", { detail: { message }, bubbles: true, composed: true }));
  }

  _banner(html) {
    this.$banner.innerHTML = html ? `<div class="banner">${html}</div>` : "";
  }

  // ------------------------------------------------------------------ editing core

  _checkpoint() {
    this._undo.push(this._json());
    if (this._undo.length > 150) this._undo.shift();
    this._redo = [];
  }

  _mutate(fn) {
    this._checkpoint();
    fn();
    this._afterChange();
  }

  _afterChange() {
    this._renderHeader();
    this._scheduleDraw();
  }

  _restore(json) {
    const data = JSON.parse(json);
    this._config.settings = data.settings;
    this._config.levels = data.levels;
    if (!this._level()) this._levelId = this._config.levels[0]?.id || null;
    if (!this._selected()) this._selectedId = null;
    this._renderAll();
  }

  _undoStep() {
    if (!this._undo.length) return;
    this._redo.push(this._json());
    this._restore(this._undo.pop());
  }

  _redoStep() {
    if (!this._redo.length) return;
    this._undo.push(this._json());
    this._restore(this._redo.pop());
  }

  async _save(force = false) {
    try {
      const res = await this._hass.callWS({
        type: "digital_twin/save",
        config: { settings: this._config.settings, levels: this._config.levels },
        revision: this._config.revision,
        force,
      });
      this._config.revision = res.revision;
      this._savedJson = this._json();
      this._banner("");
      this._renderHeader();
      this._toast("Saved");
    } catch (err) {
      if (err.code === "conflict" && !force) {
        const ok = await this._confirm({
          title: "Layout changed elsewhere",
          text: `${err.message}. Overwrite those changes with yours?`,
          confirm: "Overwrite",
          destructive: true,
        });
        return ok ? this._save(true) : undefined;
      }
      this._toast(`Save failed: ${err.message || err}`);
    }
    return undefined;
  }

  _addLevel(kind) {
    const levels = this._config.levels;
    const floors = levels.filter((l) => ["floor", "attic", "basement"].includes(l.kind));
    const top = floors.reduce((m, l) => Math.max(m, (l.elevation || 0) + (l.height || 260) + 30), 0);
    const elevation = { floor: floors.length ? top : 0, attic: top, roof: top, basement: -290, garage: 0, garden: -5, other: 0 }[kind] ?? 0;
    const count = levels.filter((l) => l.kind === kind).length;
    const name = kind === "floor" ? (count === 0 ? "Ground floor" : `Floor ${count}`) : LEVEL_KINDS[kind];
    const level = newLevel(kind, name, elevation);
    if (kind === "roof") level.height = 0;
    const garden = levels.find((l) => l.kind === "garden");
    if (garden && (kind === "floor" || kind === "garage") && elevation === 0) level.underlay = garden.id;
    this._mutate(() => levels.push(level));
    if (this._view !== "edit" && this._canEdit()) this._view = "edit";
    this._levelId = level.id;
    this._selectedId = null;
    this._renderAll();
  }

  async _menu(v) {
    switch (v) {
      case "floors": {
        const floors = Object.values(this._floors).sort((a, b) => (a.level ?? 0) - (b.level ?? 0));
        const linked = new Set(this._config.levels.map((l) => l.floor_id));
        const add = floors.filter((f) => !linked.has(f.floor_id));
        if (!add.length) return this._toast(floors.length ? "All HA floors are already linked" : "No floors defined in Home Assistant");
        this._mutate(() => {
          for (const f of add) {
            const level = newLevel("floor", f.name, (f.level ?? 0) * 290);
            if ((f.level ?? 0) < 0) level.kind = "basement";
            level.floor_id = f.floor_id;
            this._config.levels.push(level);
          }
        });
        this._levelId = this._levelId || this._config.levels[0].id;
        if (this._canEdit()) this._view = "edit";
        this._renderAll();
        return this._toast(`Added ${add.length} level(s). Use “Rooms from HA areas” to start each one.`);
      }
      case "demo":
        if (
          this._config.levels.length &&
          !(await this._confirm({ title: "Load demo house?", text: "This replaces the current layout. You can undo it until you save.", confirm: "Load demo" }))
        ) {
          return undefined;
        }
        this._mutate(() => {
          const demo = buildDemo();
          this._config.levels = demo.levels;
          this._config.settings = demo.settings;
        });
        this._levelId = this._config.levels[1].id;
        this._vp = {};
        if (this._view === "edit" || !this._config.levels.length) this._view = "edit";
        this._renderAll();
        return this._toast("Demo loaded. Entities are examples; replace them with yours, then Save.");
      case "export": {
        const blob = new Blob([JSON.stringify({ settings: this._config.settings, levels: this._config.levels }, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "digital-twin.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        return undefined;
      }
      case "import":
        this.$file.value = "";
        return this.$file.click();
      case "revert":
        if (
          !this._dirty() ||
          (await this._confirm({ title: "Discard changes?", text: "All changes since the last save are lost.", confirm: "Discard", destructive: true }))
        ) {
          const data = JSON.parse(this._savedJson);
          this._loadConfig({ ...this._config, ...data }, true);
        }
        return undefined;
      default:
        return undefined;
    }
  }

  async _importFile() {
    const file = this.$file.files[0];
    if (!file) return;
    try {
      const data = normalizeConfig(JSON.parse(await file.text()));
      this._mutate(() => {
        this._config.levels = data.levels;
        this._config.settings = data.settings;
      });
      this._levelId = this._config.levels[0]?.id || null;
      this._vp = {};
      this._renderAll();
      this._toast("Imported. Save to keep it.");
    } catch (err) {
      this._toast(`Import failed: ${err.message}`);
    }
  }

  _deleteSelected() {
    const level = this._level();
    const el = this._selected();
    if (!el) return;
    this._mutate(() => {
      level.elements = level.elements.filter((e) => e !== el && !(el.type === "wall" && e.wall === el.id));
    });
    this._selectedId = null;
    this._renderSide();
  }

  _duplicate() {
    const level = this._level();
    const el = this._selected();
    if (!el) return;
    const copy = clone(el);
    copy.id = uid(el.type);
    const d = 50;
    if (copy.type === "wall") {
      copy.x1 += d;
      copy.y1 += d;
      copy.x2 += d;
      copy.y2 += d;
    } else if (copy.points) copy.points = copy.points.map((p) => [p[0] + d, p[1] + d]);
    else if (copy.type === "door" || copy.type === "window") copy.offset = (copy.offset || 0) + (copy.width || 90) + 20;
    else {
      copy.x += d;
      copy.y += d;
    }
    this._mutate(() => level.elements.push(copy));
    this._select(copy.id);
  }

  /** Move wall end points that sat at `from` to `to` (keeps corners joined). */
  _moveConnected(level, skipId, from, to) {
    for (const w of level.elements) {
      if (w.type !== "wall" || w.id === skipId) continue;
      if (Math.abs(w.x1 - from[0]) < 0.5 && Math.abs(w.y1 - from[1]) < 0.5) {
        w.x1 = to[0];
        w.y1 = to[1];
      }
      if (Math.abs(w.x2 - from[0]) < 0.5 && Math.abs(w.y2 - from[1]) < 0.5) {
        w.x2 = to[0];
        w.y2 = to[1];
      }
    }
  }

  _addWall(level, a, b, thickness) {
    if (dist(a, b) < 1) return null;
    const exists = level.elements.some(
      (w) =>
        w.type === "wall" &&
        ((dist([w.x1, w.y1], a) < 1 && dist([w.x2, w.y2], b) < 1) || (dist([w.x1, w.y1], b) < 1 && dist([w.x2, w.y2], a) < 1))
    );
    if (exists) return null;
    const w = newElement("wall", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], thickness });
    level.elements.push(w);
    return w;
  }

  _wallsAround(room) {
    if (!room?.points) return;
    const level = this._level();
    this._mutate(() => {
      const pts = room.points;
      for (let i = 0; i < pts.length; i++) this._addWall(level, pts[i], pts[(i + 1) % pts.length], this._toolOpts.thickness);
    });
  }

  _roomsFromAreas() {
    const level = this._level();
    if (!level) return;
    const used = new Set(this._config.levels.flatMap((l) => l.elements.filter((e) => e.type === "room").map((e) => e.area_id)));
    let areas = Object.values(this._areas).filter((a) => !used.has(a.area_id));
    if (level.floor_id) areas = areas.filter((a) => a.floor_id === level.floor_id);
    if (!areas.length) {
      this._toast(level.floor_id ? "All areas of this floor already have a room" : "No unassigned areas. Link the level to an HA floor to filter.");
      return;
    }
    const b = levelBounds(level, []);
    const startX = level.elements.length ? b.maxX + 100 : 0;
    const cols = Math.ceil(Math.sqrt(areas.length));
    this._mutate(() => {
      areas.forEach((a, i) => {
        const x = startX + (i % cols) * 450;
        const y = Math.floor(i / cols) * 350;
        level.elements.push(
          newElement("room", { name: a.name, area_id: a.area_id, points: [[x, y], [x + 400, y], [x + 400, y + 300], [x, y + 300]] })
        );
      });
    });
    this._fit(level);
    this._renderSide();
    this._toast(`Added ${areas.length} room(s). Drag their corners to the real shape.`);
  }

  _placeAreaDevices(room) {
    if (!room?.area_id) return;
    const level = this._level();
    const placed = new Set(this._config.levels.flatMap((l) => l.elements.filter((e) => e.type === "device").map((e) => e.entity)));
    const h = this._hass;
    const ids = (areaIndex(h).get(room.area_id) || []).filter((eid) => {
      if (placed.has(eid) || !h.states[eid]) return false;
      const d = domainOf(eid);
      const ent = h.entities?.[eid];
      if (ent && (ent.hidden || ent.entity_category)) return false;
      const dc = h.states[eid].attributes.device_class;
      if (d === "binary_sensor") return ["motion", "occupancy", "presence", "smoke", "moisture", "carbon_monoxide", "gas"].includes(dc);
      if (d === "sensor") return dc === "temperature";
      return PLACEABLE_DOMAINS.has(d);
    });
    if (!ids.length) return this._toast("No unplaced devices in this area");
    const xs = room.points.map((p) => p[0]);
    const ys = room.points.map((p) => p[1]);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const w = Math.max(...xs) - minX;
    const hgt = Math.max(...ys) - minY;
    const cols = Math.ceil(Math.sqrt(ids.length * (w / Math.max(1, hgt))));
    const rows = Math.ceil(ids.length / cols);
    this._mutate(() => {
      ids.forEach((eid, i) => {
        let x = minX + ((i % cols) + 0.5) * (w / cols);
        let y = minY + (Math.floor(i / cols) + 0.5) * (hgt / rows);
        if (!pointInPolygon([x, y], room.points)) [x, y] = [minX + w / 2, minY + hgt / 2];
        level.elements.push(newElement("device", { x: Math.round(x), y: Math.round(y), entity: eid }));
      });
    });
    return this._toast(`Placed ${ids.length} device(s). Drag them to their real positions.`);
  }

  async _syncArea(el) {
    const level = this._level();
    const room = level.elements.find((r) => r.type === "room" && r.area_id && r.points && pointInPolygon([el.x, el.y], r.points));
    if (!room || !el.entity) return;
    const h = this._hass;
    const ent = h.entities?.[el.entity];
    try {
      if (ent?.device_id) {
        await h.callWS({ type: "config/device_registry/update", device_id: ent.device_id, area_id: room.area_id });
        if (ent.area_id && ent.area_id !== room.area_id) {
          await h.callWS({ type: "config/entity_registry/update", entity_id: el.entity, area_id: null });
        }
      } else {
        await h.callWS({ type: "config/entity_registry/update", entity_id: el.entity, area_id: room.area_id });
      }
      this._toast(`Moved to area ${this._areas[room.area_id]?.name || room.area_id}`);
    } catch (err) {
      this._toast(`Could not update area: ${err.message || err}`);
    }
  }

  // ------------------------------------------------------------------ live interaction

  _tap(id, long = false) {
    const found = this._findElement(id);
    if (!found) return;
    const h = this._hass;
    const { entity, toggle } = tapTarget(h, found.el, long);
    if (!entity) return;
    if (toggle) h.callService("homeassistant", "toggle", { entity_id: entity });
    else this._moreInfo(entity);
  }

  _moreInfo(entityId) {
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }

  // ------------------------------------------------------------------ pointer handling

  _local(e) {
    const r = this.$svg.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  _world(e) {
    const vp = this._viewport(this._level());
    const [x, y] = this._local(e);
    return [(x - vp.x) / vp.s, (y - vp.y) / vp.s];
  }

  _zoomAt(sx, sy, factor) {
    const level = this._level();
    if (!level) return;
    const vp = this._viewport(level);
    const s = Math.min(20, Math.max(0.02, vp.s * factor));
    const k = s / vp.s;
    vp.x = sx - (sx - vp.x) * k;
    vp.y = sy - (sy - vp.y) * k;
    vp.s = s;
    this._scheduleDraw();
  }

  _onWheel(e) {
    if (!this._level()) return;
    e.preventDefault();
    const [x, y] = this._local(e);
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    if (e.ctrlKey || !e.shiftKey) this._zoomAt(x, y, Math.exp(-delta * 0.0015));
  }

  _snap(p, e, { from = null, exclude = null } = {}) {
    this._snapPoint = null;
    if (e.shiftKey) return p;
    const level = this._level();
    const px = 1 / this._viewport(level).s;
    let best = null;
    let bestD = 10 * px;
    // Corners of every level of the storey snap (a garage wall to the house, a path to a wall).
    for (const el of storeyLevels(level, this._config.levels).flatMap((l) => l.elements)) {
      if (el.id === exclude) continue;
      let pts = [];
      if (el.type === "wall") pts = [[el.x1, el.y1], [el.x2, el.y2]];
      else if (el.points) pts = el.points;
      for (const q of pts) {
        const d = dist(p, q);
        if (d < bestD) {
          bestD = d;
          best = q;
        }
      }
    }
    if (best) {
      this._snapPoint = best;
      return [best[0], best[1]];
    }
    const grid = this._config.settings.grid || 0;
    const q = [snapTo(p[0], grid), snapTo(p[1], grid)];
    if (from) {
      const dx = q[0] - from[0];
      const dy = q[1] - from[1];
      const tan = Math.tan((7 * Math.PI) / 180);
      if (Math.abs(dy) < Math.abs(dx) * tan) q[1] = from[1];
      else if (Math.abs(dx) < Math.abs(dy) * tan) q[0] = from[0];
    }
    return q;
  }

  _nearestWall(p, maxPx = 30, onlyLevel = null) {
    const level = this._level();
    const px = 1 / this._viewport(level).s;
    let best = null;
    for (const lv of onlyLevel ? [onlyLevel] : storeyLevels(level, this._config.levels)) {
      for (const w of lv.elements) {
        if (w.type !== "wall") continue;
        const pr = projectOnSegment(p, [w.x1, w.y1], [w.x2, w.y2]);
        const limit = Math.max(maxPx * px, (w.thickness || 20) / 2 + 5 * px);
        if (pr.d <= limit && (!best || pr.d < best.pr.d)) best = { wall: w, pr, level: lv };
      }
    }
    return best;
  }

  /** The level of the storey a new element goes to: garden areas, trees and lines to
   * the garden; everything else to the level whose rooms contain the point. */
  _targetLevel(tool, p) {
    const level = this._level();
    const mates = storeyLevels(level, this._config.levels);
    if (mates.length < 2) return level;
    const garden = mates.find((l) => l.kind === "garden");
    const gardenKinds = new Set(["lawn", "bed", "hedge", "path", "terrace", "driveway", "pool"]);
    if (garden && (tool === "tree" || tool === "line" || (tool === "shape" && gardenKinds.has(this._toolOpts.shapeKind)))) return garden;
    const inside = mates.find(
      (l) => l.kind !== "garden" && l.elements.some((e) => e.type === "room" && e.points?.length > 2 && pointInPolygon(p, e.points))
    );
    if (inside) return inside;
    return level.kind === "garden" ? mates[mates.length - 1] : level;
  }

  _drawModeFor(tool) {
    if (tool === "rect") return "rect";
    if (tool === "room") return "poly";
    if (tool === "shape") return this._toolOpts.shapeMode || "rect";
    if (tool === "roof") return this._toolOpts.roofMode || "rect";
    if (tool === "pv") return this._toolOpts.pvMode || "rect";
    if (tool === "line") return "poly";
    return null;
  }

  _onPointerDown(e) {
    if (!this._level()) return;
    this.$svg.setPointerCapture?.(e.pointerId);
    this._pointers.set(e.pointerId, this._local(e));
    if (this._pointers.size === 2) {
      // Pinch: cancel whatever single-finger action started.
      this._drag = null;
      const [a, b] = [...this._pointers.values()];
      this._pinch = { d: dist(a, b), c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
      return;
    }
    const target = e.target;
    const local = this._local(e);
    const world = this._world(e);
    const idEl = target.closest?.("[data-id]");
    const id = idEl?.dataset.id || null;
    // A device located by BLE-Loc (live plan only) opens the details of its tracker.
    const ble = this._view === "edit" ? null : target.closest?.("[data-ble-entity]")?.dataset.bleEntity || null;
    const panStart = { kind: "pan", start: local, vp: { ...this._viewport(this._level()) }, moved: false, id, ble };

    if (this._view !== "edit" || e.button === 1 || (e.button === 0 && e.altKey)) {
      this._drag = panStart;
      if (this._view !== "edit" && (id || ble)) {
        this._longTimer = setTimeout(() => {
          if (this._drag && !this._drag.moved) {
            this._drag.longFired = true;
            if (ble) this._moreInfo(ble);
            else this._tap(id, true);
          }
        }, 550);
      }
      return;
    }
    if (e.button !== 0) return;
    // Elements of every level of the storey can be picked: switch to the level that owns it.
    if (id && !this._level().elements.some((x) => x.id === id)) {
      const owner = storeyLevels(this._level(), this._config.levels).find((l) => l.elements.some((x) => x.id === id));
      if (owner) this._levelId = owner.id;
    }
    // A new element goes to the fitting level of the storey (not while a drawing continues).
    if (this._tool !== "select" && this._tool !== "door" && this._tool !== "window" && !this._draft) {
      const target = this._targetLevel(this._tool, world);
      if (target.id !== this._levelId) this._levelId = target.id;
    }
    const level = this._level();
    const tool = this._tool;

    if (tool === "select") {
      const edge = target.closest?.("[data-edge]");
      if (edge) {
        // Opened on pointer up, otherwise the release would take the focus away again.
        e.preventDefault();
        this._drag = { kind: "edge", label: edge };
        return;
      }
      const handle = target.closest?.("[data-handle],[data-mid]");
      if (handle) {
        const el = level.elements.find((x) => x.id === handle.dataset.id);
        if (!el) return;
        if (handle.dataset.mid !== undefined) {
          const i = parseInt(handle.dataset.mid, 10);
          this._checkpoint();
          const a = el.points[i];
          const b = el.points[(i + 1) % el.points.length];
          el.points.splice(i + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
          this._drag = { kind: "handle", el, idx: String(i + 1), start: world, checkpointed: true, moved: false };
        } else {
          this._drag = { kind: "handle", el, idx: handle.dataset.handle, start: world, orig: clone(el), moved: false };
        }
        return;
      }
      if (id) {
        const el = level.elements.find((x) => x.id === id);
        if (this._selectedId !== id) this._select(id);
        this._drag = { kind: "move", el, start: world, orig: clone(el), moved: false };
        return;
      }
      if (this._selectedId) this._select(null);
      this._drag = panStart;
      return;
    }

    const mode = this._drawModeFor(tool);
    if (mode === "rect") {
      const p = this._snap(world, e);
      this._draft = { tool, rect: { a: p, b: p } };
      this._drag = { kind: "rect" };
      this._scheduleDraw();
      return;
    }
    // Other tools act on click (pointerup) so that panning with a drag still works.
    this._drag = { ...panStart, clickTool: tool };
  }

  _onPointerMove(e) {
    if (!this._level()) return;
    if (this._pointers.has(e.pointerId)) this._pointers.set(e.pointerId, this._local(e));
    if (this._pinch && this._pointers.size === 2) {
      const [a, b] = [...this._pointers.values()];
      const d = dist(a, b);
      const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const vp = this._viewport(this._level());
      vp.x += c[0] - this._pinch.c[0];
      vp.y += c[1] - this._pinch.c[1];
      this._zoomAt(c[0], c[1], d / (this._pinch.d || d));
      this._pinch = { d, c };
      return;
    }
    const drag = this._drag;
    const world = this._world(e);
    const local = this._local(e);
    this._lastLocal = local;
    this._lastWorld = world;
    if (drag && drag.kind === "pan") {
      const dx = local[0] - drag.start[0];
      const dy = local[1] - drag.start[1];
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      clearTimeout(this._longTimer);
      this.$stage.classList.add("panning");
      const vp = this._viewport(this._level());
      vp.x = drag.vp.x + dx;
      vp.y = drag.vp.y + dy;
      this._scheduleDraw();
      return;
    }
    if (this._view !== "edit") return;
    if (drag && drag.kind === "rect") {
      this._draft.rect.b = this._snap(world, e);
      this._scheduleDraw();
      return;
    }
    if (drag && (drag.kind === "move" || drag.kind === "handle")) {
      const px = 1 / this._viewport(this._level()).s;
      if (!drag.moved && dist(world, drag.start) < 4 * px) return;
      if (!drag.moved && !drag.checkpointed) this._checkpoint();
      drag.moved = true;
      this._applyDrag(drag, world, e);
      this._scheduleDraw();
      return;
    }
    // Hover feedback for drawing tools.
    const tool = this._tool;
    if (tool === "door" || tool === "window") {
      const near = this._nearestWall(world);
      if (near) {
        const width = tool === "door" ? 90 : 120;
        const offset = this._clampOffset(near.wall, near.pr.t * near.pr.len, width);
        this._preview = { type: tool, wall: near.wall, level: near.level, offset, g: openingGeometry(near.wall, { width, offset }) };
      } else this._preview = null;
      this._scheduleDraw();
    } else if (this._draft?.points) {
      const last = this._draft.points[this._draft.points.length - 1];
      this._draft.cursor = this._snap(world, e, { from: last });
      this._scheduleDraw();
    } else if (tool !== "select") {
      const before = this._snapPoint;
      this._snap(world, e);
      if (before !== this._snapPoint) this._scheduleDraw();
    }
  }

  _clampOffset(wall, offset, width) {
    const len = dist([wall.x1, wall.y1], [wall.x2, wall.y2]);
    const grid = this._config.settings.grid || 0;
    return Math.max(width / 2, Math.min(len - width / 2, snapTo(offset, grid / 2 || 0)));
  }

  _applyDrag(drag, world, e) {
    const level = this._level();
    const el = drag.el;
    const o = drag.orig;
    const grid = e.shiftKey ? 0 : this._config.settings.grid || 0;
    let dx = world[0] - drag.start[0];
    let dy = world[1] - drag.start[1];
    if (drag.kind === "handle") {
      const idx = drag.idx;
      if (idx === "rot") {
        let a = (Math.atan2(world[1] - el.y, world[0] - el.x) * 180) / Math.PI;
        if (!e.shiftKey) a = Math.round(a / 15) * 15;
        el.rotation = Math.round(a);
        return;
      }
      if (idx === "r") {
        el.r = Math.max(20, Math.round(dist(world, [el.x, el.y])));
        return;
      }
      const i = parseInt(idx, 10);
      if (el.type === "wall") {
        const other = i === 0 ? [el.x2, el.y2] : [el.x1, el.y1];
        const p = this._snap(world, e, { from: other, exclude: el.id });
        const old = i === 0 ? [el.x1, el.y1] : [el.x2, el.y2];
        if (i === 0) [el.x1, el.y1] = p;
        else [el.x2, el.y2] = p;
        this._moveConnected(level, el.id, old, p);
      } else if (el.points) {
        const p = this._snap(world, e, { exclude: el.id });
        el.points[i] = p;
      }
      return;
    }
    // Move whole element.
    if (el.type === "door" || el.type === "window") {
      const wall = level.elements.find((w) => w.id === el.wall);
      const near = this._nearestWall(world, 60, level);
      const target = near && near.wall.id !== wall?.id ? near.wall : wall;
      if (!target) return;
      const pr = projectOnSegment(world, [target.x1, target.y1], [target.x2, target.y2]);
      el.wall = target.id;
      el.offset = this._clampOffset(target, pr.t * pr.len, el.width || 90);
      return;
    }
    dx = snapTo(dx, grid);
    dy = snapTo(dy, grid);
    if (el.type === "wall") {
      const old1 = [el.x1, el.y1];
      const old2 = [el.x2, el.y2];
      el.x1 = o.x1 + dx;
      el.y1 = o.y1 + dy;
      el.x2 = o.x2 + dx;
      el.y2 = o.y2 + dy;
      this._moveConnected(level, el.id, old1, [el.x1, el.y1]);
      this._moveConnected(level, el.id, old2, [el.x2, el.y2]);
    } else if (el.points) {
      el.points = o.points.map((p) => [p[0] + dx, p[1] + dy]);
      if (o.label_pos) el.label_pos = [o.label_pos[0] + dx, o.label_pos[1] + dy];
    } else if (el.x !== undefined) {
      el.x = o.x + dx;
      el.y = o.y + dy;
    }
  }

  _onPointerUp(e, cancelled = false) {
    this._pointers.delete(e.pointerId);
    clearTimeout(this._longTimer);
    if (this._pinch) {
      if (this._pointers.size < 2) this._pinch = null;
      return;
    }
    this.$stage.classList.remove("panning");
    const drag = this._drag;
    this._drag = null;
    if (!drag || cancelled) return;
    if (drag.kind === "pan") {
      if (drag.moved || drag.longFired) return;
      if (this._view !== "edit") {
        if (drag.ble) this._moreInfo(drag.ble);
        else if (drag.id) this._tap(drag.id);
        return;
      }
      if (drag.clickTool) this._toolClick(drag.clickTool, e);
      return;
    }
    if (drag.kind === "rect") {
      this._finishRect();
      return;
    }
    if (drag.kind === "edge") {
      this._editEdge(drag.label);
      return;
    }
    if (drag.kind === "move" || drag.kind === "handle") {
      if (drag.moved || drag.checkpointed) {
        this._afterChange();
        this._renderSide();
      }
    }
  }

  _toolClick(tool, e) {
    const level = this._level();
    const world = this._world(e);
    if (tool === "wall") {
      const d = this._draft;
      const last = d?.points?.[d.points.length - 1];
      const p = this._snap(world, e, { from: last });
      if (!d) {
        this._draft = { tool, points: [p], thickness: this._toolOpts.thickness };
      } else {
        if (dist(p, last) < 1) return;
        this._mutate(() => this._addWall(level, last, p, d.thickness));
        d.points.push(p);
        if (d.points.length > 2 && dist(p, d.points[0]) < 1) this._draft = null;
      }
      this._scheduleDraw();
      return;
    }
    if (["room", "shape", "roof", "pv", "line"].includes(tool) && this._drawModeFor(tool) === "poly") {
      const d = this._draft;
      const last = d?.points?.[d.points.length - 1];
      const p = this._snap(world, e, { from: last });
      if (!d) {
        this._draft = { tool, points: [p] };
      } else {
        const px = 1 / this._viewport(level).s;
        if (tool !== "line" && d.points.length >= 3 && dist(p, d.points[0]) < 10 * px) return this._finishDraft();
        if (dist(p, last) >= 1) d.points.push(p);
      }
      this._scheduleDraw();
      return;
    }
    if (tool === "door" || tool === "window") {
      const pv = this._preview;
      if (!pv) return this._toast("Click on a wall");
      const el = newElement(tool, { wall: pv.wall.id, offset: pv.offset });
      // The opening belongs to the level of its wall.
      if (pv.level && pv.level !== level) this._levelId = pv.level.id;
      this._mutate(() => (pv.level || level).elements.push(el));
      this._select(el.id);
      return;
    }
    const p = this._snap(world, e);
    if (tool === "device" || tool === "tree" || tool === "column" || tool === "label") {
      const el = newElement(tool, { x: p[0], y: p[1] });
      this._mutate(() => level.elements.push(el));
      this._select(el.id);
      if (tool === "device" || tool === "label") {
        requestAnimationFrame(() => {
          const input = this.$side.querySelector(`input[data-name="${tool === "device" ? "entity" : "text"}"]`);
          if (input) {
            input.focus();
            input.select?.();
          }
        });
      }
    }
  }

  /** Small text field over the plan to type a length (in the panel's units). */
  _lengthInput(x, y, value, onCommit, selectAll = false) {
    this._closeLengthInput();
    const imperial = isImperial(this._hass, this._config.settings);
    const box = document.createElement("div");
    box.className = "lenedit";
    box.style.left = `${x}px`;
    box.style.top = `${y}px`;
    box.innerHTML = `<input type="text" spellcheck="false" aria-label="Length"><span>${imperial ? `For example 11' 4" · Enter` : "For example 3.45 m or 345 cm · Enter"}</span>`;
    const input = box.querySelector("input");
    input.value = value;
    this.$stage.appendChild(box);
    this._lenBox = box;
    const done = (ok) => {
      if (this._lenBox !== box) return;
      this._closeLengthInput();
      if (!ok) return;
      const cm = parseLength(input.value, imperial ? "ft" : "m");
      if (cm && cm > 0) onCommit(cm);
      else if (input.value.trim()) this._toast(`“${input.value}” is not a length`);
    };
    input.addEventListener("keydown", (ev) => {
      ev.stopPropagation();
      if (ev.key === "Enter") done(true);
      if (ev.key === "Escape") done(false);
    });
    input.addEventListener("blur", () => done(true));
    // Focus right away, so the next keystrokes already land in the field.
    input.focus();
    // Editing an existing length: select it, so typing replaces it.
    if (selectAll) input.select();
    else input.setSelectionRange(input.value.length, input.value.length);
  }

  _closeLengthInput() {
    // Clear first: removing the field fires its blur handler, which must see it closed.
    const box = this._lenBox;
    this._lenBox = null;
    if (box) box.remove();
  }

  /** Click on a length label: type the new length of that wall or edge. */
  _editEdge(label) {
    const [id, idx] = label.dataset.edge.split(":");
    const level = this._level();
    const el = level.elements.find((x) => x.id === id);
    if (!el) return;
    const imperial = isImperial(this._hass, this._config.settings);
    const sr = this.$stage.getBoundingClientRect();
    const r = label.getBoundingClientRect();
    const x = r.left + r.width / 2 - sr.left;
    const y = r.top + r.height / 2 - sr.top;
    let a;
    let b;
    if (idx === "w") {
      a = [el.x1, el.y1];
      b = [el.x2, el.y2];
    } else {
      const i = parseInt(idx, 10);
      a = el.points[i];
      b = el.points[(i + 1) % el.points.length];
    }
    this._lengthInput(x, y, formatLength(dist(a, b), imperial), (cm) => this._setEdgeLength(el, idx, cm), true);
  }

  /** Keep the start point, move the end point along the edge; connected walls follow. */
  _setEdgeLength(el, idx, cm) {
    const level = this._level();
    this._mutate(() => {
      if (idx === "w") {
        const len = dist([el.x1, el.y1], [el.x2, el.y2]) || 1;
        const old = [el.x2, el.y2];
        el.x2 = el.x1 + ((el.x2 - el.x1) / len) * cm;
        el.y2 = el.y1 + ((el.y2 - el.y1) / len) * cm;
        this._moveConnected(level, el.id, old, [el.x2, el.y2]);
        return;
      }
      const pts = el.points;
      const n = pts.length;
      const i = parseInt(idx, 10);
      const a = pts[i];
      const bi = (i + 1) % n;
      const b = pts[bi];
      const len = dist(a, b) || 1;
      const dx = ((b[0] - a[0]) / len) * cm - (b[0] - a[0]);
      const dy = ((b[1] - a[1]) / len) * cm - (b[1] - a[1]);
      // Rectangles stay rectangular: the next corner moves along.
      const moved = [bi];
      const isRect =
        n === 4 &&
        pts.every((p, k) => {
          const q = pts[(k + 1) % 4];
          const o = pts[(k + 3) % 4];
          return Math.abs((q[0] - p[0]) * (o[0] - p[0]) + (q[1] - p[1]) * (o[1] - p[1])) < 1;
        });
      if (isRect && el.type !== "line") moved.push((i + 2) % n);
      for (const k of moved) {
        const old = [...pts[k]];
        pts[k] = [pts[k][0] + dx, pts[k][1] + dy];
        // Walls that ended at this corner follow (rooms drawn with walls).
        this._moveConnected(level, null, old, pts[k]);
      }
    });
    this._renderSide();
  }

  /** While drawing: type the length of the next segment in the cursor direction. */
  _typeSegment(firstKey) {
    const d = this._draft;
    const last = d.points[d.points.length - 1];
    const toward = d.cursor || this._lastWorld || [last[0] + 100, last[1]];
    const local = this._lastLocal || [this.$stage.clientWidth / 2, this.$stage.clientHeight / 2];
    this._lengthInput(local[0] + 70, local[1] - 30, firstKey === "," ? "." : firstKey, (cm) => {
      const len = dist(last, toward) || 1;
      const ux = dist(last, toward) < 1 ? 1 : (toward[0] - last[0]) / len;
      const uy = dist(last, toward) < 1 ? 0 : (toward[1] - last[1]) / len;
      const p = [Math.round((last[0] + ux * cm) * 10) / 10, Math.round((last[1] + uy * cm) * 10) / 10];
      const level = this._level();
      if (d.tool === "wall") this._mutate(() => this._addWall(level, last, p, d.thickness));
      d.points.push(p);
      d.cursor = p;
      this._scheduleDraw();
    });
  }

  _onDblClick(e) {
    if (this._view === "edit" && this._draft?.points) {
      e.preventDefault();
      this._finishDraft();
    }
  }

  _finishRect() {
    const d = this._draft;
    this._draft = null;
    if (!d?.rect) return;
    const { a, b } = d.rect;
    const level = this._level();
    if (Math.abs(b[0] - a[0]) < 20 || Math.abs(b[1] - a[1]) < 20) return this._scheduleDraw();
    const x1 = Math.min(a[0], b[0]);
    const x2 = Math.max(a[0], b[0]);
    const y1 = Math.min(a[1], b[1]);
    const y2 = Math.max(a[1], b[1]);
    const points = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
    let el;
    this._mutate(() => {
      if (d.tool === "rect") {
        const n = level.elements.filter((x) => x.type === "room").length + 1;
        el = newElement("room", { name: `Room ${n}`, points });
        level.elements.push(el);
        if (this._toolOpts.rectWalls) {
          for (let i = 0; i < 4; i++) this._addWall(level, points[i], points[(i + 1) % 4], this._toolOpts.thickness);
        }
      } else if (d.tool === "shape") {
        el = newElement("shape", { kind: this._toolOpts.shapeKind, points });
        level.elements.push(el);
      } else if (d.tool === "roof") {
        el = newElement("roof", { style: this._toolOpts.roofStyle || "gable", points });
        level.elements.push(el);
      } else if (d.tool === "pv") {
        el = newElement("pv", { points });
        level.elements.push(el);
      }
    });
    if (el) this._select(el.id);
    return this._scheduleDraw();
  }

  _finishDraft() {
    const d = this._draft;
    this._draft = null;
    if (!d) return;
    const level = this._level();
    if (d.tool !== "wall") {
      const min = d.tool === "shape" || d.tool === "line" ? 2 : 3;
      if (d.points.length >= min) {
        let el;
        this._mutate(() => {
          if (d.tool === "room") {
            const n = level.elements.filter((x) => x.type === "room").length + 1;
            el = newElement("room", { name: `Room ${n}`, points: d.points });
          } else if (d.tool === "shape") {
            el = newElement("shape", { kind: this._toolOpts.shapeKind, points: d.points });
          } else if (d.tool === "pv") {
            el = newElement("pv", { points: d.points });
          } else if (d.tool === "line") {
            el = newElement("line", { kind: this._toolOpts.lineKind || "electricity", points: d.points });
          } else {
            el = newElement("roof", { style: this._toolOpts.roofStyle || "gable", points: d.points });
          }
          level.elements.push(el);
        });
        this._select(el.id);
      }
    }
    this._scheduleDraw();
  }

  _onKey(e) {
    if (!this.isConnected || this._view !== "edit") return;
    const path = e.composedPath();
    if (path.some((n) => n.tagName === "INPUT" || n.tagName === "SELECT" || n.tagName === "TEXTAREA")) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      return e.shiftKey ? this._redoStep() : this._undoStep();
    }
    if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      return this._redoStep();
    }
    if (mod && e.key.toLowerCase() === "s") {
      e.preventDefault();
      return this._save();
    }
    if (mod && e.key.toLowerCase() === "d") {
      e.preventDefault();
      return this._duplicate();
    }
    if (e.key === "Escape") {
      if (this._draft) return this._finishDraft();
      if (this._selectedId) return this._select(null);
      if (this._tool !== "select") return this._setTool("select");
      return undefined;
    }
    if (e.key === "Enter" && this._draft) return this._finishDraft();
    // Typing a number while drawing sets the exact length of the next segment.
    if (!mod && /^[0-9.,]$/.test(e.key) && this._draft?.points?.length) {
      e.preventDefault();
      return this._typeSegment(e.key);
    }
    if ((e.key === "Delete" || e.key === "Backspace") && this._selectedId) {
      e.preventDefault();
      return this._deleteSelected();
    }
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[e.key] && this._selectedId) {
      e.preventDefault();
      const step = (e.shiftKey ? 10 : 1) * (this._config.settings.grid || 1);
      const [dx, dy] = arrows[e.key].map((v) => v * step);
      const el = this._selected();
      const fake = { el, orig: clone(el), start: [0, 0] };
      this._mutate(() => this._applyDrag(fake, [dx, dy], { shiftKey: true }));
      return undefined;
    }
    const keys = { v: "select", w: "wall", r: "rect", p: "room", d: "door", n: "window", e: "device", g: "shape", t: "tree", o: "roof", c: "column", s: "pv", l: "line" };
    if (!mod && keys[e.key]) return this._setTool(keys[e.key]);
    return undefined;
  }
}

if (!customElements.get("digital-twin-panel")) {
  customElements.define("digital-twin-panel", DigitalTwinPanel);
}

// Exposed for the stand-alone preview page.
export { DigitalTwinPanel, deviceInfo };

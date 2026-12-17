// BLE-Loc layer: live positions of devices located by the BLE-Loc integration
// (Bluetooth room location, domain "bleloc"). BLE-Loc takes its floor plans from
// Digital Twin and sends positions in the same coordinate system (cm), per level.
//
// The layer is read-only: it is not part of the saved layout and not editable.

import { esc, round, storeyIndex } from "./model.js";
import * as I from "./icons.js";

export const BLELOC_COLOR = "#ab47bc";

const SVGNS = "http://www.w3.org/2000/svg";
const r1 = (v) => round(v, 1);

/**
 * Subscribe to the device list of BLE-Loc. Resolves to an unsubscribe function, or to
 * null when BLE-Loc is not installed, too old, or the subscription fails. Never throws
 * and never logs: without BLE-Loc the layer simply does not exist.
 */
export async function subscribeBleloc(hass, onDevices) {
  const conn = hass?.connection;
  if (!conn || typeof conn.subscribeMessage !== "function") return null;
  try {
    const unsub = await conn.subscribeMessage(
      (msg) => onDevices(Array.isArray(msg?.devices) ? msg.devices : []),
      { type: "bleloc/twin/subscribe" }
    );
    return typeof unsub === "function" ? unsub : () => {};
  } catch (err) {
    return null;
  }
}

/** Call an unsubscribe function; a closed connection must not cause noise. */
export function unsubscribeBleloc(unsub) {
  if (typeof unsub !== "function") return;
  try {
    const r = unsub();
    if (r && typeof r.catch === "function") r.catch(() => {});
  } catch (err) {
    /* connection already gone */
  }
}

const KIND_ICONS = {
  phone: I.mdiCellphone,
  watch: I.mdiWatchVariant,
  tag: I.mdiTagOutline,
  tracker: I.mdiCrosshairsGps,
  tablet: I.mdiTablet,
  laptop: I.mdiLaptop,
  headphones: I.mdiHeadphones,
  key: I.mdiKeyVariant,
  car: I.mdiCar,
  pet: I.mdiPaw,
  wallet: I.mdiWallet,
  person: I.mdiAccount,
};

/** SVG path of the device icon: its MDI icon if bundled, else one for its kind. */
export function blelocIcon(dev) {
  const name = typeof dev?.icon === "string" && dev.icon.startsWith("mdi:") ? dev.icon.slice(4) : "";
  if (name) {
    const key = `mdi${name
      .split("-")
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
      .join("")}`;
    if (typeof I[key] === "string") return I[key];
  }
  return KIND_ICONS[dev?.kind] || I.mdiBluetooth;
}

// A number, or NaN for null, "" and other non-numbers (Number(null) would be 0).
const num = (v) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number(v) : NaN);

/**
 * Devices from a BLE-Loc message, placed on the layout: those with a known level and
 * finite coordinates, each with its level and storey index (0 = lowest storey).
 */
export function placeBleDevices(devices, levels) {
  if (!Array.isArray(devices) || !Array.isArray(levels) || !levels.length) return [];
  const byId = new Map(levels.map((l) => [l.id, l]));
  const storey = storeyIndex(levels);
  const seen = new Set();
  const out = [];
  for (const d of devices) {
    if (!d || typeof d !== "object") continue;
    const level = byId.get(d.level_id);
    const x = num(d.x);
    const y = num(d.y);
    if (!level || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    const id = String(d.id ?? d.entity_id ?? `${d.name}`);
    if (seen.has(id)) continue;
    seen.add(id);
    const acc = num(d.accuracy);
    out.push({
      id,
      name: String(d.name || d.id || ""),
      person: d.person || null,
      room: d.room || null,
      kind: d.kind || null,
      entity_id: typeof d.entity_id === "string" && d.entity_id.includes(".") ? d.entity_id : null,
      icon: blelocIcon(d),
      level,
      storey: storey.get(level.id),
      x,
      y,
      accuracy: Number.isFinite(acc) && acc > 0 ? acc : 0,
      stale: !!d.stale,
    });
  }
  return out;
}

/** The placed devices drawn on the plan of `level`: those on the same storey. */
export function bleDevicesOnStorey(placed, level, levels) {
  if (!level || !placed?.length) return [];
  const want = storeyIndex(levels).get(level.id);
  return placed.filter((d) => d.storey === want);
}

/** Tooltip text: name, room and accuracy. */
export function blelocTitle(dev) {
  const bits = [dev.name];
  if (dev.room) bits.push(dev.room);
  if (dev.accuracy) bits.push(`± ${round(dev.accuracy / 100, 1)} m`);
  if (dev.stale) bits.push("not seen recently");
  return bits.join(" · ");
}

// ------------------------------------------------------------------ 2D plan layer

const at = (d) => `transform:translate(${r1(d.x)}px,${r1(d.y)}px)`;

function accClass(d) {
  return `dt-ble-acc${d.stale ? " stale" : ""}`;
}

function markClass(d) {
  return `dt-ble${d.stale ? " stale" : ""}${d.entity_id ? " linked" : ""}`;
}

/**
 * Marker in screen pixels (scaled by px): tinted circle with the icon, the name in a
 * pill below. Like device markers it shrinks a little when the plan is zoomed out
 * (radius 15 px, at least 10 px, at most 40 cm), the name keeps its size.
 */
function markInner(d, px) {
  const r = Math.max(10, Math.min(15, 40 / px));
  const w = Math.max(24, d.name.length * 6.6 + 14);
  const name = d.name
    ? `<g class="dt-pill dt-ble-name" transform="translate(0,${r1(r + 12)})"><rect x="${r1(-w / 2)}" y="-9" width="${r1(w)}" height="18" rx="9"/><text x="0" y="3.8">${esc(d.name)}</text></g>`
    : "";
  return `<title>${esc(blelocTitle(d))}</title><g transform="scale(${round(px, 4)})"><g transform="scale(${round(r / 15, 3)})"><circle class="dt-ble-bg" r="15"/><path class="dt-ble-icon" transform="translate(-10,-10) scale(.8333)" d="${d.icon}"/></g>${name}</g>`;
}

// The outline is 1.5 screen pixels wide (no vector-effect: Chrome does not repaint
// non-scaling strokes while a CSS transform transition moves them).
function accStyle(d, px) {
  const k = (v) => round(v * px, 3);
  return `stroke-width:${k(1.5)}px${d.stale ? `;stroke-dasharray:${k(6)}px ${k(5)}px` : ""}`;
}

function accInner(d, px) {
  return `<circle r="${r1(d.accuracy)}" style="${accStyle(d, px)}"/>`;
}

/**
 * The BLE-Loc layer of the live plan. Accuracy circles lie below all markers, so a
 * circle never covers another device. Each item is keyed by data-ble for updates.
 */
export function blelocLayerSvg(devices, px) {
  const accs = devices
    .filter((d) => d.accuracy > 0)
    .map((d) => `<g class="${accClass(d)}" data-ble="${esc(d.id)}" style="${at(d)}">${accInner(d, px)}</g>`)
    .join("");
  const marks = devices
    .map(
      (d) =>
        `<g class="${markClass(d)}" data-ble="${esc(d.id)}" data-ble-entity="${esc(d.entity_id || "")}" style="${at(d)}">${markInner(d, px)}</g>`
    )
    .join("");
  return `<g class="dt-ble-layer"><g class="dt-ble-accs">${accs}</g><g class="dt-ble-marks">${marks}</g></g>`;
}

function syncItems(parent, items) {
  const have = new Map([...parent.children].map((c) => [c.dataset.ble, c]));
  for (const it of items) {
    let el = have.get(it.id);
    have.delete(it.id);
    if (!el) {
      el = document.createElementNS(SVGNS, "g");
      el.dataset.ble = it.id;
      parent.appendChild(el);
    }
    if (el.getAttribute("class") !== it.cls) el.setAttribute("class", it.cls);
    if (it.entity !== undefined && el.dataset.bleEntity !== it.entity) el.dataset.bleEntity = it.entity;
    if (el._dtInner !== it.inner) {
      // The accuracy circle keeps its element, so a new radius can glide (CSS r transition).
      const circle = it.radius !== undefined ? el.querySelector("circle") : null;
      if (circle) {
        circle.setAttribute("r", r1(it.radius));
        circle.setAttribute("style", accStyle(it.d, it.px));
      } else el.innerHTML = it.inner;
      el._dtInner = it.inner;
    }
    const tr = at(it.d).slice("transform:".length);
    if (el.style.transform !== tr) el.style.transform = tr;
  }
  for (const el of have.values()) el.remove();
}

/**
 * Update the layer in place: markers keep their elements and glide to the new
 * position (CSS transition), so the rest of the plan is not redrawn.
 */
export function updateBlelocLayer(layer, devices, px) {
  const accs = layer.querySelector(".dt-ble-accs");
  const marks = layer.querySelector(".dt-ble-marks");
  if (!accs || !marks) return;
  syncItems(
    accs,
    devices.filter((d) => d.accuracy > 0).map((d) => ({ id: d.id, d, cls: accClass(d), inner: accInner(d, px), radius: d.accuracy, px }))
  );
  syncItems(
    marks,
    devices.map((d) => ({ id: d.id, d, cls: markClass(d), entity: d.entity_id || "", inner: markInner(d, px) }))
  );
}

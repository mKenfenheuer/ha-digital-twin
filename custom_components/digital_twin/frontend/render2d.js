// 2D plan renderer. Produces SVG markup in world units (cm).
//
// ctx = {
//   level, levels, hass, settings,
//   mode: "live" | "edit",
//   px,             // world units per screen pixel (keeps markers a constant size)
//   roomMode,       // auto | temperature | humidity | occupancy | none
//   night,          // sun below horizon
//   selectedId, draft, preview, view: {minX,minY,maxX,maxY},
//   prev, next,     // Maps of element id -> open fraction, used for animations
//   bleloc,         // live plan: BLE-Loc devices on this storey (see bleloc.js), or null
// }

import {
  esc,
  domainOf,
  humidityColor,
  numericState,
  openingGeometry,
  pointInPolygon,
  pointsAttr,
  polygonCentroid,
  roomSensors,
  round,
  stateOf,
  temperatureColor,
  isUnavailable,
  dist,
  formatValue,
  gableRidge,
  LINE_KINDS,
  powerWatts,
  pvModules,
  unitOf,
  numericState as numState,
  offsetPolygon,
  serpentine,
  stairLayout,
  railingEdges,
  heightToNextLevel,
  roofFaces,
  roofDrainage,
  roofOutline,
  ghostLevels,
  storeyLevels,
} from "./model.js";

export { gableRidge };
import { deviceInfo, effectsSvg, glowSvg, markerSvg } from "./glyphs.js";
import { floorPatternDefs } from "./materials.js";
import { formatLength } from "./units.js";
import { blelocLayerSvg } from "./bleloc.js";

// JPEG data URLs are expensive to build, so pattern defs are cached by material set.
let floorDefsCache = { key: "", defs: "" };

const ID = (x, y) => [x, y];
const r1 = (v) => round(v, 1);

/** Static patterns used by both renderers. */
export const STATIC_DEFS = `
<pattern id="dt-lawn" width="40" height="40" patternUnits="userSpaceOnUse">
  <rect width="40" height="40" fill="#86c06c"/>
  <path d="M5 12l3-6 3 6M24 30l3-6 3 6M30 8l2-5 2 5M10 34l2-5 2 5" stroke="#6aa553" stroke-width="2" fill="none"/>
</pattern>
<pattern id="dt-bed" width="30" height="30" patternUnits="userSpaceOnUse">
  <rect width="30" height="30" fill="#8b6b4a"/>
  <circle cx="8" cy="8" r="4" fill="#e879a6"/><circle cx="22" cy="20" r="4" fill="#facc15"/><circle cx="24" cy="6" r="3" fill="#6aa553"/><circle cx="8" cy="24" r="3" fill="#6aa553"/>
</pattern>
<pattern id="dt-hedge" width="30" height="30" patternUnits="userSpaceOnUse">
  <rect width="30" height="30" fill="#3f7d3a"/>
  <circle cx="8" cy="8" r="7" fill="#4b9145"/><circle cx="23" cy="22" r="7" fill="#4b9145"/>
</pattern>
<pattern id="dt-water" width="60" height="30" patternUnits="userSpaceOnUse">
  <rect width="60" height="30" fill="#4fb3e8"/>
  <path d="M0 15q15-8 30 0t30 0" stroke="#8fd3f7" stroke-width="3" fill="none"/>
</pattern>
<pattern id="dt-stairs" width="28" height="28" patternUnits="userSpaceOnUse">
  <rect width="28" height="28" fill="#d6d3d1"/><path d="M0 0H28" stroke="#78716c" stroke-width="3"/>
</pattern>
<pattern id="dt-deck" width="24" height="24" patternUnits="userSpaceOnUse">
  <rect width="24" height="24" fill="#c8a27a"/><path d="M0 0H24M0 12H24" stroke="#a7825c" stroke-width="2"/>
</pattern>
<pattern id="dt-paving" width="40" height="40" patternUnits="userSpaceOnUse">
  <rect width="40" height="40" fill="#b9b4ad"/><path d="M0 0H40V40M20 0V20H0" stroke="#9e9891" stroke-width="2" fill="none"/>
</pattern>
<pattern id="dt-floorheat" width="40" height="40" patternUnits="userSpaceOnUse">
  <path d="M0 10q10-8 20 0t20 0M0 30q10-8 20 0t20 0" stroke="#f97316" stroke-width="3" fill="none" stroke-opacity=".75"/>
</pattern>
<pattern id="dt-awning" width="32" height="32" patternUnits="userSpaceOnUse">
  <rect width="32" height="32" fill="#f5f5f4"/><rect width="16" height="32" fill="#2f7f86"/>
</pattern>
<pattern id="dt-roof" width="30" height="30" patternUnits="userSpaceOnUse">
  <rect width="30" height="30" fill="#b45f45"/><path d="M0 15H30M15 0V15M0 30H30M0 15V30M30 15V30" stroke="#8f4733" stroke-width="2" fill="none"/>
</pattern>`;

const SHAPE_FILL = {
  lawn: "url(#dt-lawn)",
  bed: "url(#dt-bed)",
  hedge: "url(#dt-hedge)",
  path: "url(#dt-paving)",
  terrace: "url(#dt-deck)",
  driveway: "#a8a29e",
  pool: "url(#dt-water)",
  stairs: "url(#dt-stairs)",
  carport: "rgba(148,163,184,.35)",
  furniture: "rgba(120,113,108,.35)",
  slab: "#d4d4d8",
  balcony: "url(#dt-deck)",
  other: "rgba(148,163,184,.4)",
};

// ------------------------------------------------------------------ helpers

function openingsOf(level, wall) {
  return level.elements
    .filter((o) => (o.type === "door" || o.type === "window") && o.wall === wall.id)
    .map((o) => ({ o, g: openingGeometry(wall, o) }))
    .sort((a, b) => a.g.start - b.g.start);
}

function rectAlong(a, ux, uy, from, to, t) {
  const nx = -uy * (t / 2);
  const ny = ux * (t / 2);
  const p0 = [a[0] + ux * from, a[1] + uy * from];
  const p1 = [a[0] + ux * to, a[1] + uy * to];
  return [
    [p0[0] + nx, p0[1] + ny],
    [p1[0] + nx, p1[1] + ny],
    [p1[0] - nx, p1[1] - ny],
    [p0[0] - nx, p0[1] - ny],
  ];
}

/** Solid pieces of a wall between its openings (start/end in cm along the wall). */
export function wallPieces(level, wall) {
  const len = dist([wall.x1, wall.y1], [wall.x2, wall.y2]);
  const t = wall.thickness || 20;
  const pieces = [];
  let cur = -t / 2; // square cap at the wall start
  for (const { g } of openingsOf(level, wall)) {
    if (g.start > cur) pieces.push([cur, g.start]);
    cur = Math.max(cur, g.end);
  }
  if (len + t / 2 > cur) pieces.push([cur, len + t / 2]);
  return { pieces, len, t };
}

/** How far open a door/window/cover is: 0 closed .. 1 fully open, null = unknown. */
export function openFraction(hass, eid) {
  const st = stateOf(hass, eid);
  if (!st || isUnavailable(st)) return null;
  const d = domainOf(eid);
  if (d === "cover" || d === "valve") {
    const p = st.attributes.current_position;
    if (typeof p === "number") return p / 100;
    return st.state === "open" || st.state === "opening" ? 1 : 0;
  }
  if (d === "lock") return st.state === "open" || st.state === "opening" ? 1 : 0;
  return st.state === "on" || st.state === "open" ? 1 : 0;
}

function animStyle(ctx, id, frac, valueOf, prop = "--a") {
  // Animate from the previously rendered open fraction to the current one.
  ctx.next.set(id, frac);
  const to = round(valueOf(frac), 2);
  const prev = ctx.prev.get(id);
  if (prev === undefined || Math.abs(prev - frac) < 0.001) return `${prop}:${to}`;
  return `${prop}:${to};${prop}-from:${round(valueOf(prev), 2)};animation:dt-anim-${prop.slice(2)} .9s ease-in-out`;
}

// ------------------------------------------------------------------ rooms

// Live values per room for the labels, kept outside the layout data.
const liveInfo = new WeakMap();

export function roomLive(ctx, room) {
  const s = roomSensors(ctx.hass, room);
  const temp = numericState(ctx.hass, s.temp);
  const hum = numericState(ctx.hass, s.humidity);
  const clim = stateOf(ctx.hass, s.climate);
  const action = clim?.attributes?.hvac_action;
  const heating = action === "heating" || (!action && clim?.state === "heat");
  const cooling = action === "cooling" || (!action && clim?.state === "cool");
  const motion = stateOf(ctx.hass, s.motion)?.state === "on";
  return { s, temp, hum, heating, cooling, motion, target: clim?.attributes?.temperature };
}

function roomSvg(ctx, room, ghost) {
  if (!room.points || room.points.length < 3) return "";
  const pts = pointsAttr(room.points);
  const live = ctx.mode === "live" && !ghost;
  let fill = room.floor ? `url(#dt-floor-${room.floor})` : room.color || "var(--dt-floor)";
  let overlay = "";
  if (live) {
    const info = roomLive(ctx, room);
    liveInfo.set(room, info);
    if (ctx.roomMode === "temperature" && info.temp != null) {
      fill = temperatureColor(info.temp, ctx.settings);
    } else if (ctx.roomMode === "humidity" && info.hum != null) {
      fill = humidityColor(info.hum, ctx.settings);
    } else if (ctx.roomMode === "occupancy" && info.motion) {
      fill = "#c4b5fd";
    }
    if (ctx.roomMode === "auto" || ctx.roomMode === "temperature") {
      if (info.heating && !room.floor_heating) overlay = `<polygon class="dt-heattint" points="${pts}"/>`;
      else if (info.cooling && !room.floor_heating) overlay = `<polygon class="dt-cooltint" points="${pts}"/>`;
    }
    if (room.floor_heating) {
      const cls = info.heating ? "heat" : info.cooling ? "cool" : "idle";
      overlay += `<polyline class="dt-fh ${cls}" points="${pointsAttr(serpentine(room.points, room.fh_spacing || 25))}"/>`;
    }
    if (ctx.roomMode === "auto" && info.motion) {
      overlay += `<polygon class="dt-motiontint" points="${pts}"/>`;
    }
  }
  if (!live && !ghost && room.floor_heating) {
    overlay += `<polyline class="dt-fh idle" points="${pointsAttr(serpentine(room.points, room.fh_spacing || 25))}"/>`;
  }
  const sel = ctx.selectedId === room.id ? " sel" : "";
  return `<g class="dt-room${sel}" data-id="${ghost ? "" : room.id}"><polygon points="${pts}" style="fill:${fill}"/>${overlay}</g>`;
}

function roomLabel(ctx, room) {
  if (!room.points || room.points.length < 3) return "";
  // Name in the top-left corner (like HA area cards), so it does not collide
  // with the ceiling light that usually sits in the middle of the room.
  const fs = 13 * ctx.px;
  const xs = room.points.map((p) => p[0]);
  const ys = room.points.map((p) => p[1]);
  let [x, y] = room.label_pos || [Math.min(...xs) + 10 * ctx.px + 12, Math.min(...ys) + 12 + fs * 1.4];
  if (!room.label_pos && !pointInPolygon([x, y], room.points)) [x, y] = polygonCentroid(room.points);
  const name = room.name || "";
  let sub = "";
  const info = ctx.mode === "live" ? liveInfo.get(room) : null;
  if (ctx.mode === "live" && info) {
    const bits = [];
    if (info.temp != null) bits.push(`${round(info.temp)} °`);
    if (info.hum != null) bits.push(`${Math.round(info.hum)} %`);
    if (info.heating) bits.push("Heating");
    if (info.cooling) bits.push("Cooling");
    sub = bits.join(" · ");
  } else if (ctx.mode === "edit" && room.area_id) {
    sub = ctx.areas?.[room.area_id]?.name || room.area_id;
  }
  // Text on a card-coloured chip, so it stays readable on any floor, colour and theme.
  const padX = 7 * ctx.px;
  const padY = 4 * ctx.px;
  const w = Math.max(name.length * fs * 0.56, sub.length * fs * 0.47) + padX * 2;
  const h = fs * (sub ? 2.45 : 1.3) + padY * 2;
  const bx = x - padX;
  const by = y - fs - padY + fs * 0.15;
  const lines = [`<tspan class="dt-room-name" x="${r1(x)}" dy="0">${esc(name)}</tspan>`];
  if (sub) lines.push(`<tspan class="dt-room-val" x="${r1(x)}" dy="${r1(fs * 1.25)}">${esc(sub)}</tspan>`);
  return `<g class="dt-roomlabel" data-lbl="3"><rect x="${r1(bx)}" y="${r1(by)}" width="${r1(w)}" height="${r1(h)}" rx="${r1(6 * ctx.px)}"/><text class="dt-label room" x="${r1(x)}" y="${r1(y)}" style="font-size:${r1(fs)}px">${lines.join("")}</text></g>`;
}

// ------------------------------------------------------------------ shapes, trees, roofs

/** Stairs: treads, landing and the walking line from the first step (circle) to the top (arrow). */
function stairsSvg(ctx, level, el) {
  const lay = stairLayout(el, el.rise || heightToNextLevel(ctx.levels, level));
  if (!lay) return "";
  let s = `<polygon class="dt-stair-area" points="${pointsAttr(el.points)}"/>`;
  for (const t of lay.treads) s += `<polygon class="dt-tread" points="${pointsAttr(t.q)}"/>`;
  if (lay.landing) s += `<polygon class="dt-tread landing" points="${pointsAttr(lay.landing.q)}"/>`;
  const path = lay.path;
  const [a, b] = [path[path.length - 2], path[path.length - 1]];
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const al = 14;
  const arrow = [
    [b[0] - Math.cos(ang - 0.45) * al, b[1] - Math.sin(ang - 0.45) * al],
    b,
    [b[0] - Math.cos(ang + 0.45) * al, b[1] - Math.sin(ang + 0.45) * al],
  ];
  s += `<polyline class="dt-walkline" points="${pointsAttr(path)}"/><polyline class="dt-walkline" points="${pointsAttr(arrow)}"/>`;
  s += `<circle class="dt-walkstart" cx="${r1(path[0][0])}" cy="${r1(path[0][1])}" r="6"/>`;
  return s;
}

function shapeSvg(ctx, el, ghost, level = ctx.level) {
  if (!el.points || el.points.length < 2) return "";
  const fill = el.color || SHAPE_FILL[el.kind] || SHAPE_FILL.other;
  const sel = ctx.selectedId === el.id ? " sel" : "";
  const closed = el.kind !== "path" || el.points.length > 2;
  let s = `<g class="dt-shape k-${esc(el.kind)}${sel}" data-id="${ghost ? "" : el.id}">`;
  if (el.kind === "stairs" && el.points.length >= 4) {
    s += stairsSvg(ctx, level, el);
  } else if (el.kind === "opening") {
    // Floor opening: outline with a cross, like in architectural plans
    const [p0, p1, p2, p3] = el.points;
    s += `<polygon class="dt-opening" points="${pointsAttr(el.points)}"/>`;
    if (p3) s += `<path class="dt-opening-x" d="M${r1(p0[0])} ${r1(p0[1])}L${r1(p2[0])} ${r1(p2[1])}M${r1(p1[0])} ${r1(p1[1])}L${r1(p3[0])} ${r1(p3[1])}"/>`;
  } else {
    s += closed
      ? `<polygon points="${pointsAttr(el.points)}" style="fill:${fill}"/>`
      : `<polyline points="${pointsAttr(el.points)}" style="stroke:${fill}"/>`;
  }
  if (el.kind === "balcony" || el.kind === "opening") {
    for (const [a, b] of railingEdges(level, el)) {
      s += `<line class="dt-railing" x1="${r1(a[0])}" y1="${r1(a[1])}" x2="${r1(b[0])}" y2="${r1(b[1])}"/>`;
    }
  }
  if (el.name && ctx.mode === "edit") {
    const [cx, cy] = polygonCentroid(el.points);
    s += `<text class="dt-label small" x="${r1(cx)}" y="${r1(cy)}" style="font-size:${r1(11 * ctx.px)}px">${esc(el.name)}</text>`;
  }
  return `${s}</g>`;
}

function columnSvg(ctx, el, ghost) {
  const s = el.size || 20;
  const sel = ctx.selectedId === el.id ? " sel" : "";
  const style = el.color ? ` style="fill:${esc(el.color)}"` : "";
  const body =
    el.shape === "square"
      ? `<rect x="${r1(-s / 2)}" y="${r1(-s / 2)}" width="${r1(s)}" height="${r1(s)}"${style}/>`
      : `<circle r="${r1(s / 2)}"${style}/>`;
  return `<g class="dt-column${sel}" data-id="${ghost ? "" : el.id}" transform="translate(${r1(el.x)},${r1(el.y)})">${body}</g>`;
}

function treeSvg(ctx, el, ghost) {
  const r = el.r || 150;
  const sel = ctx.selectedId === el.id ? " sel" : "";
  return `<g class="dt-tree${sel}" data-id="${ghost ? "" : el.id}" transform="translate(${r1(el.x)},${r1(el.y)})">
    <circle r="${r}" class="crown"/><circle r="${r * 0.62}" cx="${-r * 0.15}" cy="${-r * 0.15}" class="crown2"/>
    <circle r="${Math.max(6, r * 0.09)}" class="trunk"/></g>`;
}

function roofSvg(ctx, el, ghost) {
  if (!el.points || el.points.length < 3) return "";
  const sel = ctx.selectedId === el.id ? " sel" : "";
  const fill = el.color || "url(#dt-roof)";
  const lines = [];
  const pts = el.points;
  if (el.style === "gable" && pts.length === 4) {
    const { ridgeA, ridgeB } = gableRidge(el);
    lines.push(`M${r1(ridgeA[0])} ${r1(ridgeA[1])}L${r1(ridgeB[0])} ${r1(ridgeB[1])}`);
  } else if (el.style === "hip" || el.style === "pyramid") {
    // Hip lines: the borders between the faces (outline edges are drawn anyway).
    const faces = roofFaces(el, 0);
    if (faces) {
      for (const { poly } of faces) lines.push(`M${poly.map((p) => `${r1(p[0])} ${r1(p[1])}`).join("L")}Z`);
    } else {
      const c = polygonCentroid(pts);
      for (const p of pts) lines.push(`M${r1(p[0])} ${r1(p[1])}L${r1(c[0])} ${r1(c[1])}`);
    }
  }
  // Downpipes: small circles at the wall below the gutter.
  const pipes = roofDrainage(el)
    .pipes.map(({ wall }) => `<circle class="dt-downpipe" cx="${r1(wall[0])}" cy="${r1(wall[1])}" r="5"/>`)
    .join("");
  return `<g class="dt-roof${sel}" data-id="${ghost ? "" : el.id}"><polygon points="${pointsAttr(pts)}" style="fill:${fill}"/><path d="${lines.join("")}"/>${pipes}</g>`;
}

// ------------------------------------------------------------------ walls and openings

function wallSvg(ctx, level, wall, ghost) {
  const a = [wall.x1, wall.y1];
  const { pieces, len, t } = wallPieces(level, wall);
  if (len < 0.5) return "";
  const ux = (wall.x2 - wall.x1) / len;
  const uy = (wall.y2 - wall.y1) / len;
  const sel = ctx.selectedId === wall.id ? " sel" : "";
  const polys = pieces
    .map(([f, to]) => `<polygon points="${pointsAttr(rectAlong(a, ux, uy, f, to, t))}"/>`)
    .join("");
  // Invisible full-length hit area so walls stay clickable through openings.
  const hit = `<line class="dt-hit" x1="${wall.x1}" y1="${wall.y1}" x2="${wall.x2}" y2="${wall.y2}" stroke-width="${t}"/>`;
  return `<g class="dt-wall${sel}${wall.exterior === false ? " interior" : ""}" data-id="${ghost ? "" : wall.id}">${hit}${polys}</g>`;
}

function doorSvg(ctx, level, door, ghost) {
  const wall = level.elements.find((w) => w.id === door.wall);
  if (!wall) return "";
  const g = openingGeometry(wall, door);
  const live = ctx.mode === "live" && !ghost;
  const frac = live ? openFraction(ctx.hass, door.entity) : null;
  const unknown = live && door.entity && frac === null;
  const open = live ? frac || 0 : 1;
  const swing = door.swing === -1 ? -1 : 1;
  const sel = ctx.selectedId === door.id ? " sel" : "";
  const state = live ? (frac > 0 ? " open" : " closed") : "";
  const parts = [];
  const t = g.t;
  // Threshold (the gap in the wall).
  parts.push(
    `<polygon class="dt-gap" points="${pointsAttr(rectAlong(g.s, g.ux, g.uy, 0, g.w, t))}"/>`
  );
  const leaf = (hinge, dirSign, width, maxDeg, key) => {
    // dirSign: +1 leaf points along the wall direction from the hinge, -1 against it.
    const base = g.angle + (dirSign < 0 ? 180 : 0);
    const rot = maxDeg * swing * dirSign;
    const style = live ? animStyle(ctx, key, open, (p) => rot * p) : `--a:${rot}`;
    const ex = width * Math.cos((rot * Math.PI) / 180);
    const ey = width * Math.sin((rot * Math.PI) / 180);
    const sweep = rot > 0 ? 1 : 0;
    const arc =
      !live || open > 0
        ? `<path class="dt-swing" d="M${r1(width)} 0A${r1(width)} ${r1(width)} 0 0 ${sweep} ${r1(ex)} ${r1(ey)}"/>`
        : "";
    return `<g transform="translate(${r1(hinge[0])},${r1(hinge[1])}) rotate(${r1(base)})">${arc}<g class="dt-leaf" style="${style}"><rect x="0" y="-2.5" width="${r1(width)}" height="5" rx="1.5"/></g></g>`;
  };
  if (door.kind === "sliding") {
    const style = live ? animStyle(ctx, door.id, open, (p) => p * g.w * 0.85, "--s") : `--s:0`;
    parts.push(
      `<g transform="translate(${r1(g.s[0])},${r1(g.s[1])}) rotate(${r1(g.angle)})"><rect class="dt-slide-track" x="0" y="${r1(t * 0.18)}" width="${r1(g.w)}" height="3"/><g class="dt-slide" style="${style}"><rect x="0" y="${r1(-t * 0.18 - 2)}" width="${r1(g.w)}" height="5" rx="1.5"/></g></g>`
    );
  } else if (door.kind === "garage") {
    const closed = 1 - open;
    const n = 6;
    const segs = [];
    for (let i = 0; i < n; i++) {
      if ((i + 0.5) / n > closed && live) continue;
      segs.push(
        `<rect x="${r1((g.w / n) * i)}" y="-4" width="${r1(g.w / n - 2)}" height="8" rx="1"/>`
      );
    }
    const pct = live && frac !== null && frac > 0 && frac < 1 ? `${Math.round(frac * 100)}%` : "";
    parts.push(
      `<g class="dt-garage" transform="translate(${r1(g.s[0])},${r1(g.s[1])}) rotate(${r1(g.angle)})">${segs.join("")}</g>`
    );
    if (pct) {
      parts.push(
        `<text class="dt-label small" x="${r1(g.c[0] + g.nx * t)}" y="${r1(g.c[1] + g.ny * t)}" style="font-size:${r1(11 * ctx.px)}px">${pct}</text>`
      );
    }
  } else if (door.kind === "double") {
    parts.push(leaf(g.s, 1, g.w / 2, 90, `${door.id}_a`));
    parts.push(leaf(g.e, -1, g.w / 2, 90, `${door.id}_b`));
  } else {
    const hingeStart = door.hinge !== "end";
    parts.push(leaf(hingeStart ? g.s : g.e, hingeStart ? 1 : -1, g.w, 90, door.id));
  }
  if (door.cover_entity) parts.push(coverSvg(ctx, g, door, door.swing === -1 ? -1 : 1, t, live));
  if (live && door.lock_entity) {
    const ls = stateOf(ctx.hass, door.lock_entity);
    const locked = ls?.state === "locked";
    const p = [g.c[0] - g.nx * t * 1.2, g.c[1] - g.ny * t * 1.2];
    parts.push(
      `<g class="dt-lockbadge ${locked ? "locked" : "unlocked"}" transform="translate(${r1(p[0])},${r1(p[1])}) scale(${r1(ctx.px * 0.8)})"><circle r="10"/><path d="M-3.5 0V-3A3.5 3.5 0 0 1 3.5-3${locked ? "V0" : ""}"/><rect x="-5" y="-0.5" width="10" height="7" rx="1.5"/></g>`
    );
  }
  return `<g class="dt-door k-${esc(door.kind || "swing")}${sel}${state}${unknown ? " unavail" : ""}" data-id="${ghost ? "" : door.id}">${parts.join("")}</g>`;
}

/** Roller shutter, external venetian blind, awning or curtain in front of an opening. */
function coverSvg(ctx, g, el, swing, t, live) {
  const type = el.cover_type || "roller";
  const pos = live ? openFraction(ctx.hass, el.cover_entity) : 1;
  if (pos === null) return "";
  const tiltAttr = live ? stateOf(ctx.hass, el.cover_entity)?.attributes?.current_tilt_position : null;
  const out = [];
  const tr = `translate(${r1(g.s[0])},${r1(g.s[1])}) rotate(${r1(g.angle)})`;
  // In the rotated frame +y is the wall normal; the outside is -swing.
  if (type === "awning") {
    const depth = (el.awning_depth || 200) * pos;
    if (depth > 2) {
      const y0 = -swing * (t / 2);
      const y1 = y0 - swing * depth;
      out.push(`<g transform="${tr}"><rect class="dt-awning" x="-20" y="${r1(Math.min(y0, y1))}" width="${r1(g.w + 40)}" height="${r1(Math.abs(y1 - y0))}"/></g>`);
    }
  } else if (type === "curtain") {
    const half = (g.w / 2) * (1 - pos) + 6;
    const y = swing * (t / 2 + 6);
    out.push(`<g transform="${tr}"><path class="dt-curtain" d="M-6 ${r1(y)}h${r1(half)}M${r1(g.w + 6)} ${r1(y)}h${r1(-half)}"/></g>`);
  } else {
    const closed = 1 - pos;
    if (closed > 0.02) {
      const depth = 4 + 10 * closed;
      const y = -swing * (t / 2 + 2 + depth / 2);
      out.push(
        `<g transform="${tr}"><rect class="dt-shutter${type === "venetian" ? " venetian" : ""}" x="-3" y="${r1(y - depth / 2)}" width="${r1(g.w + 6)}" height="${r1(depth)}" style="opacity:${r1(0.35 + 0.65 * closed)}"/></g>`
      );
    }
  }
  const hasTilt = type === "venetian" && typeof tiltAttr === "number";
  if (live && ((pos > 0.02 && pos < 0.98) || hasTilt)) {
    const off = t + 16 * ctx.px;
    const p = [g.c[0] - g.nx * swing * off, g.c[1] - g.ny * swing * off];
    out.push(pill(ctx, p[0], p[1], `${Math.round(pos * 100)} %${hasTilt ? ` · tilt ${tiltAttr} %` : ""}`, "cover", 1));
  }
  return out.join("");
}

function windowSvg(ctx, level, win, ghost) {
  const wall = level.elements.find((w) => w.id === win.wall);
  if (!wall) return "";
  const g = openingGeometry(wall, win);
  const live = ctx.mode === "live" && !ghost;
  const t = g.t;
  const frac = live ? openFraction(ctx.hass, win.entity) : null;
  const open = frac || 0;
  const coverFrac = live && win.cover_entity ? openFraction(ctx.hass, win.cover_entity) : null;
  const shut = coverFrac === null ? 0 : 1 - coverFrac;
  const swing = win.swing === -1 ? -1 : 1;
  const sel = ctx.selectedId === win.id ? " sel" : "";
  const parts = [];
  parts.push(
    `<g transform="translate(${r1(g.s[0])},${r1(g.s[1])}) rotate(${r1(g.angle)})">` +
      `<rect class="dt-wframe" x="0" y="${r1(-t / 2)}" width="${r1(g.w)}" height="${r1(t)}"/>` +
      `<rect class="dt-glass${shut > 0.5 ? " dark" : ""}" x="2" y="-2" width="${r1(g.w - 4)}" height="4"/>` +
      `</g>`
  );
  if (live && win.entity) {
    // Casement sash swung inwards, hinged at the start of the opening.
    const w = win.sashes === 2 ? g.w / 2 : g.w;
    const style = animStyle(ctx, win.id, open, (p) => 60 * swing * p);
    parts.push(
      `<g transform="translate(${r1(g.s[0])},${r1(g.s[1])}) rotate(${r1(g.angle)})"><g class="dt-leaf sash" style="${style}"><rect x="0" y="-2" width="${r1(w)}" height="4" rx="1"/></g></g>`
    );
    if (win.sashes === 2) {
      const style2 = animStyle(ctx, `${win.id}_b`, open, (p) => -60 * swing * p);
      parts.push(
        `<g transform="translate(${r1(g.e[0])},${r1(g.e[1])}) rotate(${r1(g.angle + 180)})"><g class="dt-leaf sash" style="${style2}"><rect x="0" y="-2" width="${r1(w)}" height="4" rx="1"/></g></g>`
      );
    }
  }
  if (win.cover_entity) parts.push(coverSvg(ctx, g, win, swing, t, live));
  const state = live ? (open > 0 ? " open" : " closed") : "";
  const unknown = live && win.entity && frac === null ? " unavail" : "";
  return `<g class="dt-window${sel}${state}${unknown}" data-id="${ghost ? "" : win.id}">${parts.join("")}</g>`;
}

// ------------------------------------------------------------------ devices

function roomOfPoint(level, p) {
  return level.elements.find((r) => r.type === "room" && r.points?.length > 2 && pointInPolygon(p, r.points));
}

function devicesSvg(ctx, level) {
  const glows = [];
  const effects = [];
  const markers = [];
  const live = ctx.mode === "live";
  const clips = new Set();
  for (const el of level.elements) {
    if (el.type !== "device") continue;
    const info = deviceInfo(ctx.hass, el);
    if (live) {
      let clipId = null;
      if (info.active && (info.visual === "light" || info.visual === "led") && !el.no_clip) {
        const room = roomOfPoint(level, [el.x, el.y]);
        if (room) {
          clipId = `dtc_${room.id}`;
          if (!clips.has(clipId)) {
            clips.add(clipId);
            ctx.defs.push(`<clipPath id="${clipId}"><polygon points="${pointsAttr(room.points)}"/></clipPath>`);
          }
        }
      }
      glows.push(glowSvg(info, el, ID, ctx.defs, clipId));
      effects.push(effectsSvg(info, el, ID));
    }
    const label = ctx.mode === "edit" ? el.label || (el.entity ? el.entity.split(".")[1] : "unassigned") : el.show_label ? el.label || null : undefined;
    // 14 px when zoomed in; shrinks with the plan when zoomed out (min. 8 px), so markers do not pile up.
    const r = Math.max(8 * ctx.px, Math.min(14 * ctx.px, 24)) * (el.scale || 1);
    markers.push(markerSvg(info, el, el.x, el.y, r, { selected: ctx.selectedId === el.id, label }));
  }
  return { glows: glows.join(""), effects: effects.join(""), markers: markers.join("") };
}

// ------------------------------------------------------------------ energy: PV and utility lines

/** A value pill centred on x,y with constant screen size. data-lbl is the declutter priority. */
function pill(ctx, x, y, text, cls = "", prio = 1) {
  const w = String(text).length * 6.6 + 14;
  return `<g class="dt-pill ${cls}" data-lbl="${prio}" transform="translate(${r1(x)},${r1(y)}) scale(${round(ctx.px, 4)})"><rect x="${r1(-w / 2)}" y="-9" width="${r1(w)}" height="18" rx="9"/><text x="0" y="3.8">${esc(text)}</text></g>`;
}

/** The roof (same level) a PV array sits on, if any. */
export function roofUnder(level, el) {
  if (!el.points || el.points.length < 3) return null;
  const c = polygonCentroid(el.points);
  return (
    level.elements.find((r) => r.type === "roof" && r.points?.length > 2 && pointInPolygon(c, roofOutline(r))) || null
  );
}

/** Live PV production: watts and fraction of the array's peak power. */
export function pvLive(hass, el, count) {
  const w = el.entity ? powerWatts(hass, el.entity) : null;
  const peak = count * (el.peak || 420);
  return { w, peak, frac: w == null || !peak ? 0 : Math.max(0, Math.min(1, w / peak)) };
}

function pvSvg(ctx, level, el, ghost) {
  if (!el.points || el.points.length < 3) return "";
  const mods = pvModules(el, roofUnder(level, el));
  const live = ctx.mode === "live" && !ghost;
  const sel = ctx.selectedId === el.id ? " sel" : "";
  const info = pvLive(ctx.hass, el, mods.length);
  let s = `<g class="dt-pv${sel}" data-id="${ghost ? "" : el.id}"><polygon class="dt-pv-area" points="${pointsAttr(el.points)}"/>`;
  s += mods.map((m) => `<polygon class="dt-pv-mod" points="${pointsAttr(m.q)}"/>`).join("");
  if (live && info.frac > 0) {
    s += `<g class="dt-pv-sun" style="opacity:${round(0.15 + info.frac * 0.6, 2)}">${mods
      .map((m) => `<polygon points="${pointsAttr(m.q)}"/>`)
      .join("")}</g>`;
  }
  s += "</g>";
  if (!ghost) {
    const [cx, cy] = polygonCentroid(el.points);
    if (live && info.w != null) s += pill(ctx, cx, cy, `${formatValue(info.w, "W")} · ${Math.round(info.frac * 100)} %`, "pv", 2);
    if (ctx.mode === "edit") s += pill(ctx, cx, cy, `${mods.length} × ${el.peak || 420} Wp = ${round((mods.length * (el.peak || 420)) / 1000, 2)} kWp`, "pv", 2);
  }
  return s;
}

/** Signed flow value of a line (positive = drawing direction). */
export function lineFlow(hass, el) {
  if (!el.entity) return null;
  let v = domainOf(el.entity) === "sensor" ? powerWatts(hass, el.entity) : numState(hass, el.entity);
  if (v == null) {
    const st = stateOf(hass, el.entity);
    if (!st) return null;
    v = ["on", "open", "running"].includes(st.state) ? el.max || 1 : 0;
  }
  return el.invert ? -v : v;
}

function lineSvg(ctx, el, ghost) {
  const pts = el.points || [];
  if (pts.length < 2) return "";
  const kind = LINE_KINDS[el.kind] || LINE_KINDS.electricity;
  const w = Math.max(el.width || 6, 3 * ctx.px);
  const sel = ctx.selectedId === el.id ? " sel" : "";
  const under = (el.z || 0) < 0 ? " under" : el.overhead ? " overhead" : "";
  let s = `<g class="dt-line${sel}${under}" data-id="${ghost ? "" : el.id}" style="--lc:${kind.color}">`;
  s += `<polyline class="dt-line-base" points="${pointsAttr(pts)}" style="stroke-width:${r1(el.overhead ? Math.max(2 * ctx.px, w / 3) : w)}px"/>`;
  if (el.overhead) {
    // Utility poles at every point.
    s += pts.map((p) => `<circle class="dt-pole" cx="${r1(p[0])}" cy="${r1(p[1])}" r="${r1(Math.max(12, 5 * ctx.px))}"/>`).join("");
  }
  const live = ctx.mode === "live" && !ghost;
  let label = "";
  if (live) {
    const v = lineFlow(ctx.hass, el);
    if (v != null && Math.abs(v) > 0.001) {
      const max = el.max || 5000;
      const speed = Math.min(1, Math.abs(v) / max);
      const dash = w * 1.6;
      const period = dash * 3.5;
      const dur = round(0.5 + 2.5 * (1 - speed), 2);
      s += `<polyline class="dt-line-flow" points="${pointsAttr(v < 0 ? [...pts].reverse() : pts)}" style="stroke-width:${r1(w * 0.55)}px;stroke-dasharray:${r1(dash)} ${r1(period - dash)};--period:${r1(-period)}px;animation-duration:${dur}s"/>`;
    }
    if (v != null) {
      const unit = domainOf(el.entity) === "sensor" ? unitOf(ctx.hass, el.entity) : "";
      const text = unit === "W" || unit === "kW" ? formatValue(Math.abs(v), "W") : formatValue(Math.abs(v), unit);
      if (text) {
        let best = 0;
        for (let i = 1; i < pts.length - 1; i++) if (dist(pts[i], pts[i + 1]) > dist(pts[best], pts[best + 1])) best = i;
        const m = [(pts[best][0] + pts[best + 1][0]) / 2, (pts[best][1] + pts[best + 1][1]) / 2];
        label = pill(ctx, m[0], m[1], text, "line", 1);
      }
    }
  }
  s += "</g>";
  return s + label;
}

// ------------------------------------------------------------------ sun shadows

function hull(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** Shadows of walls and trees cast by the current sun (live plan only). */
function shadowsSvg(ctx, level) {
  const sun = ctx.sun;
  if (!sun || sun.elevation < 2) return "";
  const clouds = ctx.weather?.clouds || 0;
  const strength = Math.min(1, (sun.elevation - 2) / 10) * (1 - 0.85 * clouds);
  if (strength < 0.05) return "";
  const a = ((sun.azimuth - (ctx.settings.north || 0)) * Math.PI) / 180;
  const ux = -Math.sin(a);
  const uy = Math.cos(a);
  const k = 1 / Math.tan((sun.elevation * Math.PI) / 180);
  const out = [];
  for (const w of level.elements) {
    if (w.type !== "wall") continue;
    const { pieces, len, t } = wallPieces(level, w);
    if (len < 1) continue;
    const L = Math.min((w.height || level.height || 260) * k, 3000);
    const ax = (w.x2 - w.x1) / len;
    const ay = (w.y2 - w.y1) / len;
    for (const [f, to] of pieces) {
      const r = rectAlong([w.x1, w.y1], ax, ay, f, to, t);
      out.push(`<polygon points="${pointsAttr(hull([...r, ...r.map((p) => [p[0] + ux * L, p[1] + uy * L])]))}"/>`);
    }
  }
  for (const tr of level.elements) {
    if (tr.type !== "tree") continue;
    const r = tr.r || 150;
    const L = (tr.height || r * 2.6) * k * 0.65;
    out.push(`<ellipse cx="${r1(tr.x + ux * L)}" cy="${r1(tr.y + uy * L)}" rx="${r1(r)}" ry="${r1(r)}"/>`);
  }
  return out.length ? `<g class="dt-shadows" style="opacity:${round(0.2 * strength, 3)}">${out.join("")}</g>` : "";
}

// ------------------------------------------------------------------ main

/**
 * SVG layers of one level, or of several levels drawn as one (a storey in the live
 * plan: garden, ground floor and garage). Each layer covers all of them, so the
 * night shade and the lamp glows exist once.
 */
function levelLayers(ctx, levelOrList, ghost) {
  const lvls = Array.isArray(levelOrList) ? levelOrList : [levelOrList];
  // [element, its level] pairs of one type.
  const of = (type) => lvls.flatMap((l) => l.elements.filter((e) => e.type === type).map((e) => [e, l]));
  const live = ctx.mode === "live" && !ghost;
  const out = [];
  // Furniture, stairs, balconies and openings are drawn on top of the rooms.
  const onTop = new Set(["furniture", "stairs", "balcony", "opening"]);
  out.push(of("shape").filter(([e]) => !onTop.has(e.kind)).map(([e, l]) => shapeSvg(ctx, e, ghost, l)).join(""));
  // Tree crowns lie under the rooms, so a plan with the garden keeps the rooms readable.
  out.push(of("tree").map(([e]) => treeSvg(ctx, e, ghost)).join(""));
  out.push(of("room").map(([e]) => roomSvg(ctx, e, ghost)).join(""));
  out.push(of("shape").filter(([e]) => onTop.has(e.kind)).map(([e, l]) => shapeSvg(ctx, e, ghost, l)).join(""));
  if (live) for (const l of lvls) if (l.kind !== "roof") out.push(shadowsSvg(ctx, l));
  const devs = ghost ? [] : lvls.map((l) => devicesSvg(ctx, l)).filter(Boolean);
  if (live && ctx.night) {
    const v = ctx.view;
    out.push(
      `<rect class="dt-night" x="${r1(v.minX)}" y="${r1(v.minY)}" width="${r1(v.maxX - v.minX)}" height="${r1(v.maxY - v.minY)}"/>`
    );
  }
  if (devs.length) out.push(`<g class="dt-glows">${devs.map((d) => d.glows).join("")}</g>`);
  out.push(of("wall").map(([e, l]) => wallSvg(ctx, l, e, ghost)).join(""));
  out.push(of("column").map(([e]) => columnSvg(ctx, e, ghost)).join(""));
  out.push(of("window").map(([e, l]) => windowSvg(ctx, l, e, ghost)).join(""));
  out.push(of("door").map(([e, l]) => doorSvg(ctx, l, e, ghost)).join(""));
  for (const l of lvls) {
    const roofs = l.elements.filter((e) => e.type === "roof").map((e) => roofSvg(ctx, e, ghost)).join("");
    if (roofs) out.push(`<g class="dt-roofs${l.kind === "roof" ? "" : " faint"}">${roofs}</g>`);
  }
  out.push(of("pv").map(([e, l]) => pvSvg(ctx, l, e, ghost)).join(""));
  out.push(of("line").map(([e]) => lineSvg(ctx, e, ghost)).join(""));
  if (devs.length) out.push(`<g class="dt-effects">${devs.map((d) => d.effects).join("")}</g>`);
  out.push(
    of("label")
      .map(
        ([e]) =>
          `<text class="dt-label free${ctx.selectedId === e.id ? " sel" : ""}" data-id="${ghost ? "" : e.id}" x="${r1(e.x)}" y="${r1(e.y)}" style="font-size:${r1(e.size || 30)}px">${esc(e.text)}</text>`
      )
      .join("")
  );
  if (!ghost) out.push(of("room").map(([e]) => roomLabel(ctx, e)).join(""));
  for (const d of devs) out.push(d.markers);
  return out.join("");
}

function gridSvg(ctx) {
  const v = ctx.view;
  const grid = ctx.settings.grid || 10;
  let minor = grid;
  while (minor / ctx.px < 8) minor *= 5;
  const major = minor * 10 >= 100 ? Math.max(100, minor * 5) : 100;
  ctx.defs.push(
    `<pattern id="dt-grid-minor" width="${minor}" height="${minor}" patternUnits="userSpaceOnUse"><path d="M${minor} 0H0V${minor}" fill="none" class="dt-grid-minor" stroke-width="${r1(ctx.px)}"/></pattern>`,
    `<pattern id="dt-grid-major" width="${major}" height="${major}" patternUnits="userSpaceOnUse"><rect width="${major}" height="${major}" fill="url(#dt-grid-minor)"/><path d="M${major} 0H0V${major}" fill="none" class="dt-grid-major" stroke-width="${r1(ctx.px * 1.2)}"/></pattern>`
  );
  const x = Math.floor(v.minX / major) * major;
  const y = Math.floor(v.minY / major) * major;
  return `<rect x="${x}" y="${y}" width="${Math.ceil(v.maxX - x + major)}" height="${Math.ceil(v.maxY - y + major)}" fill="url(#dt-grid-major)" class="dt-gridrect"/>`;
}

function backgroundSvg(level) {
  const bg = level.background;
  if (!bg || !bg.url) return "";
  return `<image href="${esc(bg.url)}" x="${bg.x || 0}" y="${bg.y || 0}" width="${1000 * (bg.scale || 1)}" preserveAspectRatio="xMinYMin meet" style="opacity:${bg.opacity ?? 0.5}" class="dt-bg"/>`;
}

export function renderPlan(ctx) {
  ctx.defs = [];
  const kinds = new Set();
  for (const l of ctx.levels) for (const e of l.elements) if (e.type === "room" && e.floor) kinds.add(e.floor);
  const key = [...kinds].sort().join();
  if (key !== floorDefsCache.key) floorDefsCache = { key, defs: floorPatternDefs(kinds) };
  ctx.defs.push(floorDefsCache.defs);
  const { level } = ctx;
  const parts = [];
  if (ctx.mode === "edit") parts.push(gridSvg(ctx));
  if (ctx.mode === "edit" || level.background?.show_live) parts.push(backgroundSvg(level));
  // The plan and the editor show a whole storey (garden, ground floor, garage) as one level.
  const mates = storeyLevels(level, ctx.levels);
  const mateIds = new Set(mates.map((l) => l.id));
  for (const under of ghostLevels(level, ctx.levels)) {
    if (!mateIds.has(under.id)) parts.push(`<g class="dt-ghost">${levelLayers(ctx, under, true)}</g>`);
  }
  parts.push(levelLayers(ctx, mates, false));
  // Devices located by BLE-Loc: above rooms, walls and markers; not in the editor.
  if (ctx.mode === "live" && Array.isArray(ctx.bleloc)) parts.push(blelocLayerSvg(ctx.bleloc, ctx.px));
  if (ctx.mode === "edit") parts.push(editOverlay(ctx));
  return `<defs>${ctx.defs.join("")}</defs>${parts.join("")}`;
}

// ------------------------------------------------------------------ edit overlay

function lengthLabel(ctx, a, b, edge = null) {
  const len = dist(a, b);
  if (len < 1) return "";
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const ang = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  const rot = ang > 90 || ang < -90 ? ang + 180 : ang;
  const off = 12 * ctx.px;
  // Labels of the selected element are clickable to type an exact length.
  const attr = edge ? ` data-edge="${edge}"` : "";
  return `<text class="dt-measure${edge ? " edit" : ""}"${attr} transform="translate(${r1(m[0])},${r1(m[1])}) rotate(${r1(rot)}) translate(0,${r1(-off)})" style="font-size:${r1(11 * ctx.px)}px">${esc(formatLength(len, ctx.imperial))}</text>`;
}

function editOverlay(ctx) {
  const out = [];
  const hr = 6 * ctx.px;
  const el = ctx.level.elements.find((e) => e.id === ctx.selectedId);
  if (el) {
    let pts = [];
    let closed = false;
    if (el.type === "wall") {
      pts = [
        [el.x1, el.y1],
        [el.x2, el.y2],
      ];
      out.push(lengthLabel(ctx, pts[0], pts[1], `${el.id}:w`));
    } else if (["room", "shape", "roof", "pv", "line"].includes(el.type)) {
      pts = el.points || [];
      closed = el.type !== "line" && (el.type !== "shape" || el.kind !== "path");
      for (let i = 0; i < pts.length; i++) {
        if (!closed && i === pts.length - 1) break;
        out.push(lengthLabel(ctx, pts[i], pts[(i + 1) % pts.length], `${el.id}:${i}`));
      }
    }
    if (el.type === "roof" && pts.length > 2) {
      // Numbers of corners (C1 …) and sides (S1 …) for downpipes, wall sides and overhangs.
      const c = polygonCentroid(pts);
      const fs = 11 * ctx.px;
      const tag = (p, away, text) => {
        const dx = p[0] - c[0];
        const dy = p[1] - c[1];
        const l = Math.hypot(dx, dy) || 1;
        const x = p[0] + (dx / l) * away;
        const y = p[1] + (dy / l) * away;
        return `<text class="dt-index" x="${r1(x)}" y="${r1(y)}" dy="0.35em" style="font-size:${r1(fs)}px">${text}</text>`;
      };
      pts.forEach((p, i) => {
        const q = pts[(i + 1) % pts.length];
        out.push(tag(p, 18 * ctx.px, `C${i + 1}`));
        out.push(tag([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], -34 * ctx.px, `S${i + 1}`));
      });
    }
    if (el.type === "tree") {
      out.push(
        `<circle class="dt-handle" data-handle="r" data-id="${el.id}" cx="${r1(el.x + (el.r || 150))}" cy="${r1(el.y)}" r="${r1(hr)}"/>`
      );
    }
    if (el.type === "device" && ["ac", "camera", "led", "tv", "radiator", "fan"].includes(deviceInfo(ctx.hass, el).visual)) {
      const a = ((el.rotation || 0) * Math.PI) / 180;
      const d = 40 * ctx.px;
      out.push(
        `<line class="dt-rotline" x1="${r1(el.x)}" y1="${r1(el.y)}" x2="${r1(el.x + Math.cos(a) * d)}" y2="${r1(el.y + Math.sin(a) * d)}" stroke-width="${r1(ctx.px * 1.5)}"/><circle class="dt-handle rot" data-handle="rot" data-id="${el.id}" cx="${r1(el.x + Math.cos(a) * d)}" cy="${r1(el.y + Math.sin(a) * d)}" r="${r1(hr)}"/>`
      );
    }
    pts.forEach((p, i) => {
      out.push(
        `<circle class="dt-handle" data-handle="${i}" data-id="${el.id}" cx="${r1(p[0])}" cy="${r1(p[1])}" r="${r1(hr)}"/>`
      );
    });
    if (pts.length > 2 || ((el.type === "shape" || el.type === "line") && pts.length >= 2)) {
      const n = closed ? pts.length : pts.length - 1;
      for (let i = 0; i < n; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        out.push(
          `<circle class="dt-handle mid" data-mid="${i}" data-id="${el.id}" cx="${r1((a[0] + b[0]) / 2)}" cy="${r1((a[1] + b[1]) / 2)}" r="${r1(hr * 0.75)}"/>`
        );
      }
    }
  }
  const d = ctx.draft;
  if (d && d.points && d.points.length) {
    const pts = d.cursor ? [...d.points, d.cursor] : d.points;
    out.push(
      `<polyline class="dt-draft" points="${pointsAttr(pts)}" stroke-width="${r1(d.tool === "wall" ? d.thickness || 20 : 2 * ctx.px)}"/>`
    );
    if (d.tool !== "wall" && d.tool !== "line" && pts.length > 2) {
      out.push(`<polygon class="dt-draft-fill" points="${pointsAttr(pts)}"/>`);
    }
    for (let i = 0; i < pts.length - 1; i++) out.push(lengthLabel(ctx, pts[i], pts[i + 1]));
    for (const p of d.points) {
      out.push(`<circle class="dt-draft-pt" cx="${r1(p[0])}" cy="${r1(p[1])}" r="${r1(hr * 0.8)}"/>`);
    }
  }
  if (d && d.rect) {
    const { a, b } = d.rect;
    const pts = [a, [b[0], a[1]], b, [a[0], b[1]]];
    out.push(`<polygon class="dt-draft-fill rect" points="${pointsAttr(pts)}"/>`);
    out.push(lengthLabel(ctx, pts[0], pts[1]));
    out.push(lengthLabel(ctx, pts[1], pts[2]));
  }
  if (ctx.preview && ctx.preview.g) {
    const g = ctx.preview.g;
    out.push(
      `<polygon class="dt-preview ${ctx.preview.type}" points="${pointsAttr(rectAlong(g.s, g.ux, g.uy, 0, g.w, g.t + 8))}"/>`
    );
  }
  if (ctx.snapPoint) {
    out.push(
      `<circle class="dt-snap" cx="${r1(ctx.snapPoint[0])}" cy="${r1(ctx.snapPoint[1])}" r="${r1(hr * 1.4)}"/>`
    );
  }
  return out.join("");
}

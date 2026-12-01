// Data model, geometry and Home Assistant entity helpers.
// All plan coordinates are centimetres in one shared coordinate system, so
// floors, roof, garage and garden line up when they are stacked in 3D.

export const uid = (prefix = "e") =>
  `${prefix}_${Math.random().toString(36).slice(2, 10)}`;

export const clone = (o) => JSON.parse(JSON.stringify(o));

export const LEVEL_KINDS = {
  floor: "Floor",
  basement: "Basement",
  attic: "Attic",
  roof: "Roof",
  garage: "Garage",
  garden: "Garden / site",
  other: "Other",
};

export const SHAPE_KINDS = {
  lawn: "Lawn",
  bed: "Flower bed",
  hedge: "Hedge",
  path: "Path",
  terrace: "Terrace",
  driveway: "Driveway",
  pool: "Pool / pond",
  stairs: "Stairs",
  balcony: "Balcony",
  opening: "Stairwell / floor opening",
  carport: "Carport",
  furniture: "Furniture",
  slab: "Floor slab",
  other: "Other",
};

export const ROOF_STYLES = {
  gable: "Gable",
  hip: "Hip",
  pyramid: "Pyramid (one tip)",
  shed: "Shed (mono-pitch)",
  flat: "Flat",
};

// Visual kinds for device markers. "auto" picks from domain/device_class.
export const VISUALS = {
  auto: "Automatic",
  light: "Light",
  led: "LED strip",
  switch: "Switch / plug",
  fan: "Fan",
  ac: "Air conditioner",
  radiator: "Radiator / heater",
  thermostat: "Thermostat",
  sensor: "Sensor value",
  motion: "Motion / presence",
  contact: "Contact",
  smoke: "Smoke / CO",
  leak: "Water leak",
  camera: "Camera",
  speaker: "Speaker",
  tv: "TV / screen",
  lock: "Lock",
  sprinkler: "Sprinkler / valve",
  vacuum: "Vacuum",
  blind: "Blind / cover",
  solar_inverter: "PV inverter",
  battery: "Battery storage",
  grid: "Grid connection",
  meter_power: "Electricity meter",
  meter_gas: "Gas meter",
  meter_water: "Water meter",
  ev_charger: "EV charger",
  heat_pump: "Heat pump",
  water_heater: "Hot water tank",
  generic: "Generic",
};

// Utility lines; colours follow Home Assistant's energy dashboard.
export const LINE_KINDS = {
  electricity: { label: "Electricity", color: "var(--energy-grid-consumption-color, #488fc2)" },
  solar: { label: "PV (DC)", color: "var(--energy-solar-color, #ff9800)" },
  battery: { label: "Battery", color: "var(--energy-battery-out-color, #4db6ac)" },
  gas: { label: "Gas", color: "var(--energy-gas-color, #8e021b)" },
  water: { label: "Water", color: "var(--energy-water-color, #00bcd4)" },
  heating: { label: "Heating / hot water", color: "var(--state-climate-heat-color, #ff8100)" },
  sewer: { label: "Waste water", color: "#8d6e63" },
  data: { label: "Network / data", color: "#9575cd" },
};

export const TAP_ACTIONS = {
  auto: "Automatic",
  toggle: "Toggle",
  "more-info": "Show details",
  none: "Nothing",
};

export const DEFAULT_SETTINGS = {
  grid: 10,
  temp_min: 16,
  temp_max: 26,
  humidity_min: 30,
  humidity_max: 70,
};

export function emptyConfig() {
  return { revision: 0, settings: { ...DEFAULT_SETTINGS }, levels: [] };
}

// Levels whose elevations lie within this many cm form one storey, so the garden,
// the ground floor and the garage stay together.
const STOREY_TOLERANCE = 50;

/** Map of level id -> storey index (0 = lowest), grouping nearly equal elevations. */
export function storeyIndex(levels) {
  const sorted = [...levels].sort((a, b) => (a.elevation || 0) - (b.elevation || 0));
  const out = new Map();
  let idx = -1;
  let start = -Infinity;
  for (const l of sorted) {
    const e = l.elevation || 0;
    if (e - start > STOREY_TOLERANCE) {
      idx++;
      start = e;
    }
    out.set(l.id, idx);
  }
  // A roof with a level in its tip (a loft above the eaves) belongs to that level's
  // storey: "up to" the loft shows the roof, "up to" the floor below hides it.
  for (const l of sorted) {
    if (l.kind !== "roof") continue;
    const above = sorted.find((o) => o.kind !== "roof" && o.kind !== "garden" && (o.elevation || 0) > (l.elevation || 0));
    if (above) out.set(l.id, out.get(above.id));
  }
  // Keep the indices 0, 1, 2 … without gaps.
  const used = [...new Set(out.values())].sort((a, b) => a - b);
  for (const [id, v] of out) out.set(id, used.indexOf(v));
  return out;
}

// Which level names a storey: a floor before a garage, a garage before the garden.
const STOREY_RANK = { floor: 0, attic: 0, basement: 0, other: 1, roof: 1, garage: 2, garden: 3 };

/**
 * Storeys from bottom to top: { main, levels }. levels lists the garden first and the
 * main level last (drawing order); main names the storey.
 */
export function storeys(levels) {
  const idx = storeyIndex(levels);
  const groups = [];
  for (const l of levels) (groups[idx.get(l.id)] ||= []).push(l);
  return groups.filter(Boolean).map((g) => {
    const main = [...g].sort((a, b) => (STOREY_RANK[a.kind] ?? 1) - (STOREY_RANK[b.kind] ?? 1))[0];
    const order = [...g].sort((a, b) => (a === main) - (b === main) || (b.kind === "garden") - (a.kind === "garden"));
    return { main, levels: order };
  });
}

/** All levels on the same storey as this one, in drawing order (this one's storey main last). */
export function storeyLevels(level, levels) {
  return storeys(levels).find((s) => s.levels.includes(level))?.levels || [level];
}

/** Levels drawn dimmed below a plan: the chosen underlay plus every other level on the same storey. */
export function ghostLevels(level, levels) {
  const storey = storeyIndex(levels);
  const mine = storey.get(level.id);
  const out = levels.filter(
    (l) => l.id !== level.id && l.kind !== "roof" && (l.id === level.underlay || storey.get(l.id) === mine)
  );
  // The garden lies below everything else.
  return out.sort((a, b) => (b.kind === "garden") - (a.kind === "garden"));
}

/** Fill in defaults for a stored layout. */
export function normalizeConfig(config) {
  const c = { ...emptyConfig(), ...(config || {}) };
  c.settings = { ...DEFAULT_SETTINGS, ...(c.settings || {}) };
  c.levels = (c.levels || []).map((l) => {
    const base = newLevel(l.kind || "floor", l.name);
    return { ...base, ...l, background: { ...base.background, ...(l.background || {}) }, elements: l.elements || [] };
  });
  return c;
}

export function newLevel(kind = "floor", name = "", elevation = 0) {
  return {
    id: uid("lvl"),
    name: name || LEVEL_KINDS[kind] || "Level",
    kind,
    floor_id: null,
    elevation,
    height: kind === "garden" ? 0 : 260,
    show_in_3d: true,
    underlay: null,
    background: { url: "", opacity: 0.5, scale: 1, x: 0, y: 0 },
    elements: [],
  };
}

export const ELEMENT_DEFAULTS = {
  wall: { thickness: 20, height: null },
  room: { name: "Room", area_id: null, color: "", floor_heating: false },
  door: { width: 90, hinge: "start", swing: 1, kind: "swing", entity: "" },
  window: { width: 120, sill: 90, height: 120, entity: "", cover_entity: "" },
  device: {
    entity: "",
    visual: "auto",
    label: "",
    tap_action: "auto",
    rotation: 0,
    radius: 300,
    z: null,
  },
  shape: { kind: "lawn", name: "", height: 0 },
  tree: { r: 150 },
  column: { size: 20, shape: "round", color: "" },
  roof: { style: "gable", pitch: 35, overhang: 40, color: "", rotate: false },
  label: { text: "Label", size: 30 },
  pv: { name: "PV", entity: "", peak: 420, module_w: 113, module_h: 172, landscape: false, gap: 2, tilt: 0 },
  line: { kind: "electricity", entity: "", max: 5000, invert: false, z: 0, width: 6 },
};

export function newElement(type, props) {
  return { id: uid(type), type, ...clone(ELEMENT_DEFAULTS[type] || {}), ...props };
}

// ---------------------------------------------------------------- geometry

export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const snapTo = (v, grid) => (grid > 0 ? Math.round(v / grid) * grid : v);
export const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

export function projectOnSegment(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy || 1;
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const x = a[0] + dx * t;
  const y = a[1] + dy * t;
  return { t, x, y, d: Math.hypot(p[0] - x, p[1] - y), len: Math.sqrt(len2) };
}

export function polygonArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

export function polygonCentroid(pts) {
  const a = polygonArea(pts);
  if (Math.abs(a) < 1e-6) {
    const n = pts.length || 1;
    return [pts.reduce((s, p) => s + p[0], 0) / n, pts.reduce((s, p) => s + p[1], 0) / n];
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    const f = x1 * y2 - x2 * y1;
    cx += (x1 + x2) * f;
    cy += (y1 + y2) * f;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

export function pointInPolygon(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function pointsAttr(pts) {
  return pts.map((p) => `${round(p[0], 2)},${round(p[1], 2)}`).join(" ");
}

/** Geometry of a door or window that sits on a wall. */
export function openingGeometry(wall, op) {
  const a = [wall.x1, wall.y1];
  const b = [wall.x2, wall.y2];
  const len = dist(a, b) || 1;
  const ux = (b[0] - a[0]) / len;
  const uy = (b[1] - a[1]) / len;
  const w = Math.min(op.width || 90, len);
  const start = Math.max(0, Math.min(len - w, (op.offset || 0) - w / 2));
  const s = [a[0] + ux * start, a[1] + uy * start];
  const e = [s[0] + ux * w, s[1] + uy * w];
  return {
    s,
    e,
    c: [(s[0] + e[0]) / 2, (s[1] + e[1]) / 2],
    ux,
    uy,
    nx: -uy,
    ny: ux,
    w,
    t: wall.thickness || 20,
    start,
    end: start + w,
    angle: (Math.atan2(uy, ux) * 180) / Math.PI,
  };
}

export function elementPoints(el) {
  switch (el.type) {
    case "wall":
      return [
        [el.x1, el.y1],
        [el.x2, el.y2],
      ];
    case "room":
    case "shape":
    case "roof":
    case "pv":
    case "line":
      return el.points || [];
    case "device":
    case "tree":
    case "column":
    case "label":
      return [[el.x, el.y]];
    default:
      return [];
  }
}

export function levelBounds(level, levels = []) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (p, pad = 0) => {
    minX = Math.min(minX, p[0] - pad);
    minY = Math.min(minY, p[1] - pad);
    maxX = Math.max(maxX, p[0] + pad);
    maxY = Math.max(maxY, p[1] + pad);
  };
  const consider = (lvl) => {
    for (const el of lvl.elements) {
      for (const p of elementPoints(el)) add(p, el.type === "tree" ? el.r || 100 : 0);
    }
  };
  consider(level);
  for (const under of ghostLevels(level, levels)) consider(under);
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 1200, maxY: 900 };
  return { minX, minY, maxX, maxY };
}

// ---------------------------------------------------------------- entities

export const domainOf = (eid) => (eid ? eid.split(".")[0] : "");

export function stateOf(hass, eid) {
  return eid && hass && hass.states ? hass.states[eid] : undefined;
}

export function friendlyName(hass, eid) {
  const st = stateOf(hass, eid);
  return (st && st.attributes.friendly_name) || eid || "";
}

const ON_STATES = new Set([
  "on",
  "open",
  "opening",
  "closing",
  "unlocked",
  "unlocking",
  "playing",
  "home",
  "cleaning",
  "heat",
  "cool",
  "heat_cool",
  "dry",
  "fan_only",
  "auto",
  "detected",
  "problem",
]);

export function isActive(st) {
  if (!st) return false;
  if (st.state === "unavailable" || st.state === "unknown") return false;
  return ON_STATES.has(st.state);
}

export function isUnavailable(st) {
  return !st || st.state === "unavailable" || st.state === "unknown";
}

export function entityAreaId(hass, eid) {
  const ent = hass && hass.entities ? hass.entities[eid] : undefined;
  if (!ent) return null;
  if (ent.area_id) return ent.area_id;
  const dev = ent.device_id && hass.devices ? hass.devices[ent.device_id] : undefined;
  return dev ? dev.area_id || null : null;
}

let areaIndexCache = { entities: null, devices: null, index: new Map() };

/** Map of area_id -> entity ids, rebuilt only when the registries change. */
export function areaIndex(hass) {
  if (!hass || !hass.entities) return new Map();
  if (areaIndexCache.entities === hass.entities && areaIndexCache.devices === hass.devices) {
    return areaIndexCache.index;
  }
  const index = new Map();
  for (const eid of Object.keys(hass.entities)) {
    const area = entityAreaId(hass, eid);
    if (!area) continue;
    if (!index.has(area)) index.set(area, []);
    index.get(area).push(eid);
  }
  areaIndexCache = { entities: hass.entities, devices: hass.devices, index };
  return index;
}

function firstInArea(hass, areaId, test) {
  if (!areaId) return "";
  for (const eid of areaIndex(hass).get(areaId) || []) {
    const st = hass.states[eid];
    if (st && test(eid, st)) return eid;
  }
  return "";
}

const numeric = (st) => st && !Number.isNaN(parseFloat(st.state));

/** Sensors used to colour a room: explicit choice first, then the room's area. */
const TOGGLE_DOMAINS = new Set(["light", "switch", "fan", "input_boolean", "siren", "humidifier"]);

/** What a tap on an element does: { entity, toggle } (entity null: nothing). */
export function tapTarget(hass, el, long = false) {
  let entity = null;
  let toggle = false;
  if (el.type === "device") {
    entity = el.entity;
    const action = el.tap_action || "auto";
    if (action === "none" && !long) return { entity: null, toggle: false };
    toggle = !long && (action === "toggle" || (action === "auto" && TOGGLE_DOMAINS.has(domainOf(entity))));
  } else if (el.type === "door") entity = el.entity || el.lock_entity;
  else if (el.type === "window") entity = el.entity || el.cover_entity;
  else if (el.type === "room") {
    const s = roomSensors(hass, el);
    entity = s.climate || s.temp || s.humidity || s.motion;
  }
  return { entity: entity || null, toggle };
}

export function roomSensors(hass, room) {
  const area = room.area_id;
  const dc = (st) => st.attributes.device_class;
  return {
    temp:
      room.temp_entity ||
      firstInArea(hass, area, (e, st) => domainOf(e) === "sensor" && dc(st) === "temperature" && numeric(st)) ||
      firstInArea(hass, area, (e, st) => domainOf(e) === "climate" && st.attributes.current_temperature != null),
    humidity:
      room.humidity_entity ||
      firstInArea(hass, area, (e, st) => domainOf(e) === "sensor" && dc(st) === "humidity" && numeric(st)),
    climate:
      room.climate_entity || firstInArea(hass, area, (e) => domainOf(e) === "climate"),
    motion:
      room.motion_entity ||
      firstInArea(
        hass,
        area,
        (e, st) =>
          domainOf(e) === "binary_sensor" && ["motion", "occupancy", "presence"].includes(dc(st))
      ),
  };
}

export function numericState(hass, eid) {
  const st = stateOf(hass, eid);
  if (!st) return null;
  if (domainOf(eid) === "climate") {
    const v = parseFloat(st.attributes.current_temperature);
    return Number.isNaN(v) ? null : v;
  }
  const v = parseFloat(st.state);
  return Number.isNaN(v) ? null : v;
}

export function unitOf(hass, eid) {
  const st = stateOf(hass, eid);
  if (!st) return "";
  if (domainOf(eid) === "climate") return hass.config?.unit_system?.temperature || "°C";
  return st.attributes.unit_of_measurement || "";
}

/** Resolve which marker to draw for a device element. */
export function deviceVisual(el, st) {
  if (el.visual && el.visual !== "auto") return el.visual;
  const domain = domainOf(el.entity);
  const dc = st?.attributes?.device_class;
  switch (domain) {
    case "light":
      return "light";
    case "switch":
    case "input_boolean":
      return "switch";
    case "fan":
      return "fan";
    case "climate": {
      const modes = st?.attributes?.hvac_modes || [];
      return modes.includes("cool") ? "ac" : "radiator";
    }
    case "water_heater":
      return "water_heater";
    case "camera":
      return "camera";
    case "media_player":
      return dc === "tv" ? "tv" : "speaker";
    case "lock":
      return "lock";
    case "vacuum":
    case "lawn_mower":
      return "vacuum";
    case "valve":
      return "sprinkler";
    case "cover":
      return "blind";
    case "binary_sensor":
      if (["motion", "occupancy", "presence"].includes(dc)) return "motion";
      if (["smoke", "carbon_monoxide", "gas"].includes(dc)) return "smoke";
      if (["moisture"].includes(dc)) return "leak";
      return "contact";
    case "sensor":
      if (dc === "battery") return "battery";
      if (dc === "gas") return "meter_gas";
      if (dc === "water") return "meter_water";
      return "sensor";
    default:
      return "generic";
  }
}

export function lightColor(st) {
  const a = st?.attributes || {};
  if (Array.isArray(a.rgb_color)) return `rgb(${a.rgb_color.join(",")})`;
  if (Array.isArray(a.hs_color)) return `hsl(${a.hs_color[0]}, ${Math.max(40, a.hs_color[1])}%, 60%)`;
  const k = a.color_temp_kelvin;
  if (k) {
    if (k < 3000) return "rgb(255,180,90)";
    if (k < 4500) return "rgb(255,214,150)";
    return "rgb(225,235,255)";
  }
  return "rgb(255,205,110)";
}

export function brightnessFactor(st) {
  const b = st?.attributes?.brightness;
  return typeof b === "number" ? Math.max(0.15, b / 255) : 1;
}

/** Interpolate along a colour scale: stops = [[value, [r,g,b]], ...]. */
export function scaleColor(value, stops) {
  if (value == null) return null;
  if (value <= stops[0][0]) return `rgb(${stops[0][1].join(",")})`;
  for (let i = 1; i < stops.length; i++) {
    const [v1, c1] = stops[i];
    const [v0, c0] = stops[i - 1];
    if (value <= v1) {
      const f = (value - v0) / (v1 - v0 || 1);
      const c = c0.map((x, j) => Math.round(x + (c1[j] - x) * f));
      return `rgb(${c.join(",")})`;
    }
  }
  return `rgb(${stops[stops.length - 1][1].join(",")})`;
}

export function temperatureColor(t, settings) {
  const lo = settings.temp_min ?? 16;
  const hi = settings.temp_max ?? 26;
  const mid = (lo + hi) / 2;
  return scaleColor(t, [
    [lo, [59, 130, 246]],
    [mid - (hi - lo) / 6, [34, 197, 194]],
    [mid, [74, 222, 128]],
    [mid + (hi - lo) / 6, [250, 204, 21]],
    [hi, [239, 68, 68]],
  ]);
}

export function humidityColor(h, settings) {
  const lo = settings.humidity_min ?? 30;
  const hi = settings.humidity_max ?? 70;
  return scaleColor(h, [
    [lo - 10, [217, 119, 6]],
    [lo, [250, 204, 21]],
    [(lo + hi) / 2, [74, 222, 128]],
    [hi, [56, 189, 248]],
    [hi + 10, [37, 99, 235]],
  ]);
}

export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Short, human-readable state text for labels. */
export function stateText(hass, eid) {
  const st = stateOf(hass, eid);
  if (!st) return "?";
  const n = parseFloat(st.state);
  if (!Number.isNaN(n) && st.attributes.unit_of_measurement) {
    return `${round(n, Math.abs(n) < 100 ? 1 : 0)} ${st.attributes.unit_of_measurement}`;
  }
  return st.state;
}

/** Format a numeric state; watts above 1000 become kW. */
export function formatValue(value, unit) {
  if (value == null || Number.isNaN(value)) return "";
  if (unit === "W" && Math.abs(value) >= 1000) return `${round(value / 1000, 1)} kW`;
  if (unit === "Wh" && Math.abs(value) >= 1000) return `${round(value / 1000, 1)} kWh`;
  return `${round(value, Math.abs(value) < 10 ? 1 : 0)}${unit ? ` ${unit}` : ""}`;
}

/** Value in watts if the entity is a power sensor (W or kW), else the raw number. */
export function powerWatts(hass, eid) {
  const v = numericState(hass, eid);
  if (v == null) return null;
  const unit = unitOf(hass, eid);
  if (unit === "kW") return v * 1000;
  if (unit === "MW") return v * 1e6;
  return v;
}

// ---------------------------------------------------------------- roofs & PV

/** Offset a polygon outwards by d (cm), mitred corners. */
export function offsetPolygon(pts, d) {
  if (!d) return pts;
  const ccw = polygonArea(pts) > 0 ? 1 : -1;
  const n = pts.length;
  const unit = (v) => {
    const l = Math.hypot(v[0], v[1]) || 1;
    return [v[0] / l, v[1] / l];
  };
  return pts.map((p, i) => {
    const a = pts[(i - 1 + n) % n];
    const b = pts[(i + 1) % n];
    const e1 = unit([p[0] - a[0], p[1] - a[1]]);
    const e2 = unit([b[0] - p[0], b[1] - p[1]]);
    const n1 = [e1[1] * ccw, -e1[0] * ccw];
    const n2 = [e2[1] * ccw, -e2[0] * ccw];
    const m = unit([n1[0] + n2[0], n1[1] + n2[1]]);
    const cos = m[0] * n1[0] + m[1] * n1[1] || 1;
    // Mitre length, limited to 3× the distance (works for outward and inward offsets).
    const k = Math.sign(d) * Math.min(Math.abs(d / cos), Math.abs(d) * 3);
    return [p[0] + m[0] * k, p[1] + m[1] * k];
  });
}

/** Overhang (cm) of every side of a roof: "Overhang per side" in drawing order, else the overhang. */
export function roofOverhangs(roof) {
  const n = (roof.points || []).length;
  const all = roof.overhang ?? 40;
  const per = String(roof.overhang_sides ?? "")
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number);
  return Array.from({ length: n }, (_, i) => (Number.isFinite(per[i]) ? per[i] : all));
}

/** Roof outline including the overhang, which may differ from side to side. */
export function roofOutline(roof) {
  const pts = roof.points || [];
  const d = roofOverhangs(roof);
  if (pts.length < 3) return pts;
  if (d.every((v) => v === d[0])) return offsetPolygon(pts, d[0]);
  const ccw = polygonArea(pts) > 0 ? 1 : -1;
  const n = pts.length;
  // Each side moves outwards by its own overhang; corners are where neighbouring sides meet.
  const lines = pts.map((p, i) => {
    const q = pts[(i + 1) % n];
    const l = dist(p, q) || 1;
    const u = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    const nn = [u[1] * ccw, -u[0] * ccw];
    return { p: [p[0] + nn[0] * d[i], p[1] + nn[1] * d[i]], u };
  });
  return pts.map((p, i) => {
    const A = lines[(i - 1 + n) % n];
    const B = lines[i];
    const den = A.u[0] * B.u[1] - A.u[1] * B.u[0];
    if (Math.abs(den) < 1e-6) return B.p;
    const t = ((B.p[0] - A.p[0]) * B.u[1] - (B.p[1] - A.p[1]) * B.u[0]) / den;
    return [A.p[0] + A.u[0] * t, A.p[1] + A.u[1] * t];
  });
}

/** Ridge of a 4-point gable roof, along the longer side unless rotated. */
export function gableRidge(el) {
  const [a, b, c, d] = el.points;
  const longAB = dist(a, b) >= dist(b, c);
  const alongAB = el.rotate ? !longAB : longAB;
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  if (alongAB) return { ridgeA: mid(d, a), ridgeB: mid(b, c), alongAB };
  return { ridgeA: mid(a, b), ridgeB: mid(c, d), alongAB };
}

function distToLine(p, a, b) {
  const l = dist(a, b) || 1;
  return Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / l;
}

/** Edge indices (0-based) of a roof that run against a wall: no slope rises from them. */
export function roofWallEdges(roof) {
  return new Set(
    String(roof.wall_edges ?? "")
      .split(/[ ,;]+/)
      .filter(Boolean)
      .map((n) => parseInt(n, 10) - 1)
      .filter((n) => n >= 0)
  );
}

/** Keep the part of a convex polygon where a·x + b·y + c <= 0. */
export function clipHalf(poly, { a, b, c }) {
  const out = [];
  const f = (p) => a * p[0] + b * p[1] + c;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const fp = f(p);
    const fq = f(q);
    if (fp <= 0) out.push(p);
    if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) {
      const t = fp / (fp - fq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

export function isConvex(poly) {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const [p, q, r] = [poly[i], poly[(i + 1) % poly.length], poly[(i + 2) % poly.length]];
    const cr = (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]);
    if (Math.abs(cr) < 1e-6) continue;
    if (sign && Math.sign(cr) !== sign) return false;
    sign = Math.sign(cr);
  }
  return true;
}

/**
 * Faces of a hip roof over any convex outline: every edge carries a slope at
 * the roof pitch, and each face is where its slope is the lowest (so faces
 * meet in hips). Edges against a wall get no slope. Returns
 * [{ poly, plane: { a, b, c } }] with height = a·x + b·y + c above the base,
 * or null for concave outlines.
 */
export function hipFaces(roof, overhang) {
  const base = overhang === undefined ? roofOutline(roof) : offsetPolygon(roof.points || [], overhang);
  if (base.length < 3 || !isConvex(base)) return null;
  const tan = Math.tan(((roof.pitch ?? 35) * Math.PI) / 180);
  const sgn = polygonArea(base) > 0 ? 1 : -1;
  const walls = roofWallEdges(roof);
  const planes = [];
  base.forEach((p, i) => {
    if (walls.has(i)) return;
    const q = base[(i + 1) % base.length];
    const L = dist(p, q) || 1;
    // Distance into the polygon from this edge, times the pitch.
    const k = (sgn * tan) / L;
    planes.push({ a: -k * (q[1] - p[1]), b: k * (q[0] - p[0]), c: k * ((q[1] - p[1]) * p[0] - (q[0] - p[0]) * p[1]) });
  });
  if (!planes.length) return null;
  const faces = [];
  for (const pl of planes) {
    let poly = base;
    for (const o of planes) {
      if (o === pl || poly.length < 3) continue;
      poly = clipHalf(poly, { a: pl.a - o.a, b: pl.b - o.b, c: pl.c - o.c });
    }
    if (poly.length >= 3 && Math.abs(polygonArea(poly)) > 1) faces.push({ poly, plane: pl });
  }
  return faces;
}

/**
 * Faces of a pyramid roof: every sloped side rises to one tip. The tip sits in the
 * middle of the sides against a wall (a bay leaning on the house: half a pyramid),
 * otherwise in the centre. Its height gives the faces the pitch on average.
 */
export function pyramidFaces(roof, overhang) {
  const base = overhang === undefined ? roofOutline(roof) : offsetPolygon(roof.points || [], overhang);
  if (base.length < 3 || !isConvex(base)) return null;
  const walls = roofWallEdges(roof);
  const edges = base.map((p, i) => [p, base[(i + 1) % base.length], i]);
  const wallEdges = edges.filter(([, , i]) => walls.has(i));
  const sloped = edges.filter(([, , i]) => !walls.has(i));
  if (!sloped.length) return null;
  let tip;
  if (wallEdges.length) {
    const mids = wallEdges.map(([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    tip = [mids.reduce((s, m) => s + m[0], 0) / mids.length, mids.reduce((s, m) => s + m[1], 0) / mids.length];
  } else {
    tip = polygonCentroid(base);
  }
  const tan = Math.tan(((roof.pitch ?? 35) * Math.PI) / 180);
  const H = (sloped.reduce((s, [a, b]) => s + distToLine(tip, a, b), 0) / sloped.length) * tan;
  const faces = [];
  for (const [p, q] of sloped) {
    // Plane z = a·x + b·y + c through p and q (height 0) and the tip (height H).
    const ux = q[0] - p[0];
    const uy = q[1] - p[1];
    const d = ux * (tip[1] - p[1]) - uy * (tip[0] - p[0]);
    if (Math.abs(d) < 1e-6) continue;
    const a = (-uy * H) / d;
    const b = (ux * H) / d;
    faces.push({ poly: [p, q, tip], plane: { a, b, c: -(a * p[0] + b * p[1]) } });
  }
  return faces.length ? faces : null;
}

/** Faces with their planes for hip roofs over any outline and for pyramid roofs, or null. */
export function roofFaces(roof, overhang) {
  if (roof.style === "pyramid") return pyramidFaces(roof, overhang);
  if (roof.style === "hip" && ((roof.points || []).length !== 4 || roofWallEdges(roof).size)) return hipFaces(roof, overhang);
  return null;
}

/**
 * Gutters and downpipes of a roof in plan coordinates. Gutters run along the eaves
 * (sides where the roof surface stays at its base height); flat roofs have none.
 * Downpipes stand at the corners listed in roof.downpipes (1 = first point drawn),
 * at the wall below the gutter.
 */
export function roofDrainage(roof) {
  const none = { gutters: [], pipes: [] };
  const pts = roof.points || [];
  if (roof.style === "flat" || roof.gutter === "none" || pts.length < 3) return none;
  const base = roofOutline(roof);
  const walls = roofWallEdges(roof);
  const n = base.length;
  const eave = base.map((p, i) => {
    if (walls.has(i)) return false;
    const q = base[(i + 1) % n];
    const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    return [p, mid, q].every((x) => roofHeightAt(roof, x) < 1);
  });
  const gutters = base.map((p, i) => (eave[i] ? [p, base[(i + 1) % n]] : null)).filter(Boolean);
  const pipes = [];
  const corners = String(roof.downpipes ?? "")
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map((v) => Math.round(Number(v)) - 1);
  const ccw = polygonArea(pts) > 0 ? 1 : -1;
  for (const i of new Set(corners)) {
    if (!(i >= 0 && i < n)) continue;
    // The gutter that ends or starts at this corner.
    const prev = (i - 1 + n) % n;
    const e = eave[i] ? [i, (i + 1) % n] : eave[prev] ? [i, prev] : null;
    if (!e) continue;
    const [c, other] = e;
    const L = dist(base[c], base[other]) || 1;
    const u = [(base[other][0] - base[c][0]) / L, (base[other][1] - base[c][1]) / L];
    const inset = Math.min(15, L / 2);
    const outlet = [base[c][0] + u[0] * inset, base[c][1] + u[1] * inset];
    // At the wall: the outline corner, moved along the side and 6 cm out from the wall.
    const w0 = pts[c];
    const w1 = pts[other];
    const Lw = dist(w0, w1) || 1;
    const uw = [(w1[0] - w0[0]) / Lw, (w1[1] - w0[1]) / Lw];
    const sideOut = other === (c + 1) % n ? 1 : -1;
    const nw = [uw[1] * ccw * sideOut, -uw[0] * ccw * sideOut];
    const wall = [w0[0] + uw[0] * inset + nw[0] * 6, w0[1] + uw[1] * inset + nw[1] * 6];
    pipes.push({ corner: c, outlet, wall });
  }
  return { gutters, pipes };
}

/**
 * Height (cm above its level) of a column: its own height, else up to the lowest
 * roof above it (on this level or a higher one), else up to the ceiling.
 */
export function columnHeight(levels, level, el) {
  if (el.height) return el.height;
  const elev = level.elevation || 0;
  const p = [el.x, el.y];
  let best = Infinity;
  for (const l of levels) {
    for (const r of l.elements) {
      if (r.type !== "roof" || !r.points || r.points.length < 3) continue;
      const base = (l.elevation || 0) + (r.base ?? (l.kind === "roof" ? 0 : l.height || 260));
      if (base < elev + 50 || !pointInPolygon(p, roofOutline(r))) continue;
      // The lowest roof point over the column's footprint, so its top stays under a sloped roof.
      const h = (el.size || 20) / 2;
      const under = [p, [p[0] - h, p[1] - h], [p[0] + h, p[1] - h], [p[0] + h, p[1] + h], [p[0] - h, p[1] + h]];
      const low = r.style === "flat" ? 0 : Math.min(...under.map((q) => roofHeightAt(r, q)));
      best = Math.min(best, base + low - 1);
    }
  }
  return Number.isFinite(best) ? best - elev : level.height || 260;
}

/** Height (cm) of the roof surface above its base at plan point p. */
export function roofHeightAt(roof, p) {
  const base = roofOutline(roof);
  const tan = Math.tan(((roof.pitch ?? 35) * Math.PI) / 180);
  if (roof.style === "flat") return 25;
  if (roof.style === "pyramid") {
    // The surface is the lowest of the face planes (the pyramid is convex).
    const faces = pyramidFaces(roof);
    if (faces) return Math.max(0, Math.min(...faces.map(({ plane: f }) => f.a * p[0] + f.b * p[1] + f.c)));
  }
  const edges = base.map((q, i) => [q, base[(i + 1) % base.length]]);
  const walls = roofWallEdges(roof);
  let use = edges.filter((_, i) => !walls.has(i));
  if (!use.length) use = edges;
  if (roof.style === "gable" && base.length === 4) {
    const { alongAB } = gableRidge({ ...roof, points: base });
    use = alongAB ? [edges[0], edges[2]] : [edges[1], edges[3]];
  } else if (roof.style === "shed") {
    use = [edges[0]];
  }
  return Math.max(0, Math.min(...use.map(([a, b]) => distToLine(p, a, b))) * tan);
}

/** Lay out PV modules inside the array outline. Returns quads in plan coordinates. */
export function pvModules(el, roof = null) {
  const pts = el.points || [];
  if (pts.length < 3) return [];
  const [p0, p1] = pts;
  const len = dist(p0, p1) || 1;
  const u = [(p1[0] - p0[0]) / len, (p1[1] - p0[1]) / len];
  let n = [-u[1], u[0]];
  // Make n point into the polygon.
  const c = polygonCentroid(pts);
  if ((c[0] - p0[0]) * n[0] + (c[1] - p0[1]) * n[1] < 0) n = [-n[0], -n[1]];
  const mw = el.landscape ? el.module_h || 172 : el.module_w || 113;
  let mh = el.landscape ? el.module_w || 113 : el.module_h || 172;
  // On a pitched roof the modules appear shorter in the plan.
  if (roof && roof.style !== "flat") mh *= Math.cos(((roof.pitch ?? 35) * Math.PI) / 180);
  if (el.tilt) mh *= Math.cos((el.tilt * Math.PI) / 180);
  const gap = el.gap ?? 2;
  const rowGap = el.tilt ? mh * 0.8 : gap;
  let maxU = -Infinity;
  let maxN = -Infinity;
  let minU = Infinity;
  let minN = Infinity;
  for (const q of pts) {
    const du = (q[0] - p0[0]) * u[0] + (q[1] - p0[1]) * u[1];
    const dn = (q[0] - p0[0]) * n[0] + (q[1] - p0[1]) * n[1];
    minU = Math.min(minU, du);
    maxU = Math.max(maxU, du);
    minN = Math.min(minN, dn);
    maxN = Math.max(maxN, dn);
  }
  const at = (du, dn) => [p0[0] + u[0] * du + n[0] * dn, p0[1] + u[1] * du + n[1] * dn];
  const out = [];
  for (let dn = minN + gap; dn + mh <= maxN + 0.01; dn += mh + rowGap) {
    for (let du = minU + gap; du + mw <= maxU + 0.01; du += mw + gap) {
      const q = [at(du, dn), at(du + mw, dn), at(du + mw, dn + mh), at(du, dn + mh)];
      if (q.every((v) => pointInPolygon(v, pts))) out.push(q);
    }
  }
  return out.map((q) => ({ q, n }));
}

/** Underfloor heating loop: a serpentine path inside a room polygon. */
export function serpentine(pts, spacing = 25, inset = 20) {
  if (!pts || pts.length < 3) return [];
  const ys = pts.map((p) => p[1]);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const rows = [];
  for (let y = minY + inset; y <= maxY - inset; y += spacing) {
    const xs = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
    }
    xs.sort((m, n) => m - n);
    if (xs.length >= 2 && xs[xs.length - 1] - xs[0] > inset * 2) rows.push([y, xs[0] + inset, xs[xs.length - 1] - inset]);
  }
  const path = [];
  rows.forEach(([y, x0, x1], i) => {
    if (i % 2 === 0) path.push([x0, y], [x1, y]);
    else path.push([x1, y], [x0, y]);
  });
  return path;
}

// ---------------------------------------------------------------- stairs, railings

/**
 * Steps of a stair drawn as a rectangle. The first edge (p0 → p1) is where the
 * stair starts; it rises towards the opposite edge. With two flights (half
 * turn), the first flight runs on the p0 half, the landing lies at the far end
 * and the second flight comes back on the p1 half.
 * Returns treads [{ q: quad, top }], landing, walking line and riser height.
 */
export function stairLayout(el, rise = 285) {
  const pts = el.points || [];
  if (pts.length < 4) return null;
  const [p0, p1, , p3] = pts;
  const W = dist(p0, p1);
  const D = dist(p0, p3);
  if (W < 20 || D < 20) return null;
  const u = [(p1[0] - p0[0]) / W, (p1[1] - p0[1]) / W];
  const v = [(p3[0] - p0[0]) / D, (p3[1] - p0[1]) / D];
  const at = (a, b) => [p0[0] + u[0] * a + v[0] * b, p0[1] + u[1] * a + v[1] * b];
  const quad = (a0, a1, b0, b1) => [at(a0, b0), at(a1, b0), at(a1, b1), at(a0, b1)];
  const N = Math.max(2, Math.round(el.steps || rise / 17.5));
  const r = rise / N;
  const treads = [];
  if ((el.flights || 1) >= 2) {
    const n1 = Math.ceil(N / 2);
    const n2 = N - n1;
    const landing = Math.min(W / 2, D * 0.4);
    const run = D - landing;
    const t1 = run / Math.max(1, n1 - 1);
    const t2 = run / Math.max(1, n2 - 1);
    for (let k = 1; k < n1; k++) treads.push({ q: quad(0, W / 2, (k - 1) * t1, k * t1), top: k * r });
    for (let k = 1; k < n2; k++) treads.push({ q: quad(W / 2, W, run - k * t2, run - (k - 1) * t2), top: (n1 + k) * r });
    const top2 = (n1 + Math.max(1, n2 - 1)) * r;
    return {
      treads,
      landing: { q: quad(0, W, run, D), top: n1 * r },
      // Handrail lines with the tread height at both ends. The inner side
      // between the flights always gets one; outer sides only when free.
      rails: [
        { a: at(W / 2, 0), b: at(W / 2, run), h0: r, h1: n1 * r, inner: true },
        { a: at(W / 2, run), b: at(W / 2, 0), h0: n1 * r, h1: top2, inner: true },
        { a: at(0, 0), b: at(0, run), h0: r, h1: n1 * r },
        { a: at(0, run), b: at(0, D), h0: n1 * r, h1: n1 * r },
        { a: at(0, D), b: at(W, D), h0: n1 * r, h1: n1 * r },
        { a: at(W, D), b: at(W, run), h0: n1 * r, h1: n1 * r },
        { a: at(W, run), b: at(W, 0), h0: n1 * r, h1: top2 },
      ],
      path: [at(W / 4, t1 / 2), at(W / 4, run + landing / 2), at((3 * W) / 4, run + landing / 2), at((3 * W) / 4, t2 / 2)],
      riser: r,
      steps: N,
    };
  }
  const t = D / Math.max(1, N - 1);
  for (let k = 1; k < N; k++) treads.push({ q: quad(0, W, (k - 1) * t, k * t), top: k * r });
  const rails = [
    { a: at(0, 0), b: at(0, D), h0: r, h1: (N - 1) * r },
    { a: at(W, 0), b: at(W, D), h0: r, h1: (N - 1) * r },
  ];
  return { treads, landing: null, rails, path: [at(W / 2, t / 2), at(W / 2, D - t / 2)], riser: r, steps: N };
}

function distToSegment(p, a, b) {
  return projectOnSegment(p, a, b).d;
}

/**
 * Edges of a balcony or floor opening that get a railing: every edge except
 * those along a wall of the same level and the ones listed as open.
 */
export function railingEdges(level, el) {
  const pts = el.points || [];
  const walls = (level?.elements || []).filter((w) => w.type === "wall");
  const open = new Set(
    String(el.open_edges ?? "")
      .split(/[ ,;]+/)
      .filter(Boolean)
      .map((n) => parseInt(n, 10) - 1)
  );
  const edges = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (open.has(i) || dist(a, b) < 5) continue;
    if (!alongWall(walls, a, b)) edges.push([a, b]);
  }
  return edges;
}

/** True if the segment a–b runs along (next to) one of the walls. */
export function alongWall(walls, a, b) {
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return walls.some((w) => w.type === "wall" && distToSegment(m, [w.x1, w.y1], [w.x2, w.y2]) <= (w.thickness || 20) / 2 + 25);
}

/** Height from a level to the next level above it (for stairs), or the fallback. */
export function heightToNextLevel(levels, level, fallback = 280) {
  const elev = level.elevation || 0;
  const above = (levels || [])
    .filter((l) => l.kind !== "garden" && l.kind !== "roof" && (l.elevation || 0) > elev + 50)
    .map((l) => l.elevation || 0);
  return above.length ? Math.min(...above) - elev : fallback;
}

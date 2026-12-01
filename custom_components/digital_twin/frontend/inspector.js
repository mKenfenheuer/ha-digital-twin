// Property editor. Each section is an ha-form schema (Home Assistant's own
// form component with entity/area/floor selectors). When ha-form is not
// available, the same schema is rendered with plain inputs.

import {
  LINE_KINDS,
  LEVEL_KINDS,
  pvModules,
  ROOF_STYLES,
  SHAPE_KINDS,
  TAP_ACTIONS,
  VISUALS,
  dist,
  esc,
  friendlyName,
  pointInPolygon,
  roomSensors,
  round,
} from "./model.js";
import { deviceInfo } from "./glyphs.js";
import { roofUnder } from "./render2d.js";
import { FLOOR_MATERIALS } from "./materials.js";
import { UNIT_SYSTEMS, formatLength, isImperial, parseLength } from "./units.js";

// Length fields follow the unit system of the panel (set when sections are built).
let IMP = false;
function useUnits(p) {
  IMP = isImperial(p?.hass, p?._config?.settings);
}
import * as I from "./icons.js";

const COVER_TYPES = {
  roller: "Roller shutter (Rollladen)",
  venetian: "External venetian blind (Raffstore / Jalousie)",
  awning: "Awning (Markise)",
  curtain: "Curtain / interior blind",
};

const opts = (obj) => Object.entries(obj).map(([value, label]) => ({ value: String(value), label }));

const S = {
  text: (name, label, extra = {}) => ({ name, label, selector: { text: {} }, ...extra }),
  num: (name, label, { min, max, step = 1, unit = "", ...extra } = {}) =>
    unit === "cm" ? S.len(name, label, { min, step, ...extra }) : {
    name,
    label,
    selector: { number: { mode: "box", step, ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), ...(unit ? { unit_of_measurement: unit } : {}) } },
    ...extra,
  },
  // A length stored in cm: a number field in cm (metric) or a text field in feet and inches (imperial).
  len: (name, label, { min, step = 1, ...extra } = {}) =>
    IMP
      ? { name, label, len: true, selector: { text: {} }, ...extra, helper: [extra.helper, `For example 11' 4"`].filter(Boolean).join(" · ") }
      : { name, label, len: true, selector: { number: { mode: "box", step, ...(min !== undefined ? { min } : {}), unit_of_measurement: "cm" } }, ...extra },
  bool: (name, label, extra = {}) => ({ name, label, selector: { boolean: {} }, ...extra }),
  select: (name, label, options, extra = {}) => ({ name, label, selector: { select: { mode: "dropdown", options: opts(options) } }, ...extra }),
  entity: (name, label, filter, dl, extra = {}) => ({
    name,
    label,
    selector: { entity: filter ? { filter } : {} },
    dl,
    ...extra,
  }),
  area: (name, label, extra = {}) => ({ name, label, selector: { area: {} }, ...extra }),
  floor: (name, label, extra = {}) => ({ name, label, selector: { floor: {} }, ...extra }),
  color: (name, label, extra = {}) => ({ name, label, selector: { color_rgb: {} }, color: true, ...extra }),
};

export const hexToRgb = (hex) => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || "");
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : undefined;
};
export const rgbToHex = (rgb) =>
  Array.isArray(rgb) ? `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}` : null;

export function getPath(obj, path) {
  return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

/** Flat ha-form data for a section. */
export function sectionData(section, target) {
  const data = {};
  for (const item of section.schema) {
    let v = item.value !== undefined ? item.value : getPath(target, item.name);
    if (item.color) v = hexToRgb(v);
    if (item.len && IMP && typeof v === "number") v = formatLength(v, true);
    if (item.selector.select && v !== undefined && v !== null) v = String(v);
    if (v !== undefined && v !== null) data[item.name] = v;
  }
  return data;
}

/** Convert a value coming from the form back to what is stored. */
export function fromForm(item, v) {
  if (v === undefined || v === "" || (Array.isArray(v) && !v.length && !item.color)) return null;
  if (item.len && typeof v === "string") {
    // Imperial text input; undefined = not (yet) a valid length, keep the old value.
    const cm = parseLength(v, "in");
    return cm == null ? undefined : Math.round(cm * 10) / 10;
  }
  if (item.color) return rgbToHex(v);
  if (item.asNumber) return v === null ? null : Number(v);
  return v;
}

// ------------------------------------------------------------------ sections

export function levelSections(p, level) {
  useUnits(p);
  const others = { "": "None" };
  for (const l of p._config.levels) if (l.id !== level.id) others[l.id] = l.name;
  return [
    {
      title: "Level",
      scope: "level",
      schema: [
        S.text("name", "Name"),
        S.select("kind", "Kind", LEVEL_KINDS),
        S.floor("floor_id", "Home Assistant floor", { dlSelect: "floors" }),
        S.num("elevation", "Elevation", { step: 5, unit: "cm" }),
        S.num("height", "Wall height", { step: 5, min: 0, unit: "cm" }),
        S.bool("show_in_3d", "Show in 3D", { value: level.show_in_3d !== false }),
        S.select("underlay", "Show level below", others),
      ],
      actions: [
        { id: "rooms-from-areas", label: "Rooms from areas", icon: I.mdiHomeImportOutline },
        { id: "dup-level", label: "Duplicate", icon: I.mdiContentCopy },
        { id: "del-level", label: "Delete", icon: I.mdiDelete, danger: true },
      ],
    },
    {
      title: "Tracing image",
      scope: "level",
      schema: [
        S.text("background.url", "Image URL", { helper: "For example /local/plan.png (file in /config/www)" }),
        S.num("background.opacity", "Opacity", { step: 0.05, min: 0, max: 1 }),
        S.num("background.scale", "Real width", { step: 0.1, min: 0.1, unit: "m" }),
        S.num("background.x", "Offset X", { step: 10, unit: "cm" }),
        S.num("background.y", "Offset Y", { step: 10, unit: "cm" }),
        S.bool("background.show_live", "Show in live view"),
      ],
    },
  ];
}

const POWER = [{ domain: "sensor", device_class: "power" }];

export function settingsSections(p) {
  useUnits(p);
  return [
    {
      title: "Energy summary",
      scope: "settings",
      schema: [
        S.entity("energy.solar_power", "Solar power", POWER, "dl-power"),
        S.entity("energy.grid_power", "Grid power", POWER, "dl-power", { helper: "Positive = import from the grid" }),
        S.bool("energy.grid_invert", "Grid sensor is positive on export"),
        S.entity("energy.battery_power", "Battery power", POWER, "dl-power", { helper: "Positive = charging" }),
        S.bool("energy.battery_invert", "Battery sensor is positive on discharge"),
        S.entity("energy.battery_soc", "Battery charge", [{ domain: "sensor", device_class: "battery" }], "dl-battery"),
        S.entity("energy.home_power", "Home consumption", POWER, "dl-power"),
        S.entity("energy.gas_flow", "Gas flow", [{ domain: "sensor" }], "dl-all"),
        S.entity("energy.water_flow", "Water flow", [{ domain: "sensor" }], "dl-all"),
      ],
      note: "Shown as a summary card in the plan and 3D views. Leave empty to hide.",
    },
    {
      title: "Site",
      scope: "settings",
      schema: [
        S.select("units", "Units", UNIT_SYSTEMS),
        S.num("grid", "Snap grid", { step: 1, min: 0, unit: "cm" }),
        S.entity("weather_entity", "Weather", [{ domain: "weather" }], "dl-weather", { helper: "Empty: first weather entity" }),
        S.bool("weather_fx", "Show weather effects", { value: p?._config?.settings?.weather_fx !== false }),
        S.num("north", "North direction", { step: 5, unit: "°", helper: "Compass direction of the top of the plan; places the sun in 3D" }),
        S.num("temp_min", "Cold below", { step: 0.5, unit: "°" }),
        S.num("temp_max", "Hot above", { step: 0.5, unit: "°" }),
        S.num("humidity_min", "Dry below", { step: 1, unit: "%" }),
        S.num("humidity_max", "Humid above", { step: 1, unit: "%" }),
      ],
    },
  ];
}

const TEMP_FILTER = [{ domain: "sensor", device_class: "temperature" }, { domain: "climate" }];
const DOOR_FILTER = [
  { domain: "binary_sensor", device_class: ["door", "garage_door", "opening", "window"] },
  { domain: "cover" },
  { domain: "lock" },
];

export function elementSections(p, level, el) {
  useUnits(p);
  const h = p.hass;
  const common = [
    { id: "dup", label: "Duplicate", icon: I.mdiContentCopy },
    { id: "front", label: "Front", icon: I.mdiArrangeBringForward },
    { id: "back", label: "Back", icon: I.mdiArrangeSendBackward },
    { id: "delete", label: "Delete", icon: I.mdiDelete, danger: true },
  ];
  let schema = [];
  let note = "";
  let actions = [];
  switch (el.type) {
    case "wall":
      schema = [
        S.num("_length", "Length", { step: 1, min: 1, unit: "cm", value: round(dist([el.x1, el.y1], [el.x2, el.y2])) }),
        S.num("thickness", "Thickness", { step: 1, min: 1, unit: "cm" }),
        S.num("height", "Height", { step: 5, unit: "cm", helper: `Empty: level height (${level.height} cm)` }),
      ];
      note = "Drag the end points to reshape; connected walls follow. Place doors and windows onto walls.";
      break;
    case "room": {
      const auto = roomSensors(h, { ...el, temp_entity: "", humidity_entity: "", climate_entity: "", motion_entity: "" });
      const autoHelp = (eid) => (eid ? `Automatic: ${friendlyName(h, eid)}` : "Empty: taken from the area");
      schema = [
        S.text("name", "Name"),
        S.area("area_id", "Area", { dlSelect: "areas" }),
        S.select("floor", "Floor", FLOOR_MATERIALS),
        ...(el.floor ? [] : [S.color("color", "Floor colour")]),
        S.bool("floor_heating", "Underfloor heating"),
        ...(el.floor_heating ? [S.num("fh_spacing", "Loop spacing", { step: 5, min: 10, unit: "cm" })] : []),
        S.entity("temp_entity", "Temperature", TEMP_FILTER, "dl-temp", { helper: autoHelp(auto.temp) }),
        S.entity("humidity_entity", "Humidity", [{ domain: "sensor", device_class: "humidity" }], "dl-hum", { helper: autoHelp(auto.humidity) }),
        S.entity("climate_entity", "Climate", [{ domain: "climate" }], "dl-climate", { helper: autoHelp(auto.climate) }),
        S.entity("motion_entity", "Presence", [{ domain: "binary_sensor", device_class: ["motion", "occupancy", "presence"] }], "dl-motion", {
          helper: autoHelp(auto.motion),
        }),
      ];
      actions = [{ id: "walls-around", label: "Add walls", icon: I.mdiWall }];
      if (el.area_id) actions.push({ id: "area-devices", label: "Place area devices", icon: I.mdiMapMarkerRadius });
      break;
    }
    case "door":
      schema = [
        S.select("kind", "Type", { swing: "Single", double: "Double", sliding: "Sliding", garage: "Garage / roller" }),
        S.entity("entity", "Open sensor", DOOR_FILTER, "dl-door", { helper: "Door contact, cover or lock" }),
        S.entity("lock_entity", "Lock", [{ domain: "lock" }], "dl-lock"),
        S.entity("cover_entity", "Shutter, blind or awning", [{ domain: "cover" }], "dl-cover"),
        S.select("cover_type", "Cover type", COVER_TYPES),
        ...(el.cover_type === "awning" ? [S.num("awning_depth", "Awning depth", { step: 10, min: 50, unit: "cm" })] : []),
        S.num("width", "Width", { step: 5, min: 30, unit: "cm" }),
        S.num("height", "Height", { step: 5, unit: "cm", helper: "Empty: 210 cm" }),
        S.num("offset", "Position on wall", { step: 1, unit: "cm", value: round(el.offset) }),
        S.select("hinge", "Hinge", { start: "Start of wall", end: "End of wall" }),
        S.select("swing", "Opens to", { 1: "Side A", "-1": "Side B" }, { asNumber: true }),
        S.color("color", "Colour"),
      ];
      note = "Drag a door along its wall or onto another wall.";
      break;
    case "window":
      schema = [
        S.entity("entity", "Open sensor", [{ domain: "binary_sensor" }], "dl-window"),
        S.entity("cover_entity", "Shutter, blind or awning", [{ domain: "cover" }], "dl-cover"),
        S.select("cover_type", "Cover type", COVER_TYPES, { helper: "Venetian blinds use the cover's tilt position" }),
        S.num("width", "Width", { step: 5, min: 20, unit: "cm" }),
        S.num("sill", "Sill height", { step: 5, min: 0, unit: "cm" }),
        S.num("height", "Height", { step: 5, min: 10, unit: "cm" }),
        S.num("offset", "Position on wall", { step: 1, unit: "cm", value: round(el.offset) }),
        ...(el.cover_type === "awning" ? [S.num("awning_depth", "Awning depth", { step: 10, min: 50, unit: "cm" })] : []),
        S.select("sashes", "Sashes", { 1: "One", 2: "Two" }, { asNumber: true }),
        S.select("swing", "Inside is", { 1: "Side A", "-1": "Side B" }, { asNumber: true }),
      ];
      break;
    case "device": {
      const info = deviceInfo(h, el);
      schema = [
        S.entity("entity", "Entity", null, "dl-all"),
        S.select("visual", "Shown as", VISUALS, { helper: el.visual === "auto" || !el.visual ? `Automatic: ${VISUALS[info.visual]}` : "" }),
        S.text("label", "Label"),
        S.bool("show_label", "Show label in live view"),
        S.select("tap_action", "Tap action", TAP_ACTIONS),
        S.num("rotation", "Direction", { step: 15, unit: "°", helper: "Where air blows, cameras look and screens face" }),
        S.num("radius", info.visual === "camera" ? "Range" : "Reach", { step: 10, min: 0, unit: "cm", helper: "Glow radius of lights, spray radius of sprinklers" }),
      ];
      if (info.visual === "camera") schema.push(S.num("fov", "Field of view", { step: 5, min: 10, max: 170, unit: "°" }));
      if (info.visual === "led") schema.push(S.num("length", "Strip length", { step: 10, unit: "cm" }));
      if (["battery", "ev_charger", "meter_power"].includes(info.visual)) {
        schema.push(S.entity("power_entity", "Power sensor", POWER, "dl-power", { helper: info.visual === "battery" ? "Positive = charging" : "" }));
      }
      if (info.visual === "battery" || info.visual === "grid") {
        schema.push(S.bool("invert", info.visual === "battery" ? "Positive means discharging" : "Positive means export"));
      }
      schema.push(
        S.num("z", "Mounting height", { step: 10, unit: "cm", helper: "Empty: automatic" }),
        S.num("scale", "Marker size", { step: 0.1, min: 0.4, max: 3 })
      );
      const room = level.elements.find((r) => r.type === "room" && r.area_id && r.points && pointInPolygon([el.x, el.y], r.points));
      if (room && el.entity) {
        const name = p._areas?.[room.area_id]?.name || room.area_id;
        actions = [{ id: "sync-area", label: `Move to area “${name}”`, icon: I.mdiHomeImportOutline }];
      }
      break;
    }
    case "shape":
      schema = [S.select("kind", "Kind", SHAPE_KINDS), S.text("name", "Name")];
      if (el.kind === "stairs") {
        schema.push(
          S.select("flights", "Layout", { 1: "Straight", 2: "Half turn with landing" }, { asNumber: true }),
          S.num("steps", "Risers", { step: 1, min: 2, helper: "Total number of risers, e.g. 16" }),
          S.num("rise", "Total rise", { step: 5, unit: "cm", helper: "Empty: up to the next floor" }),
          S.select("railing", "Handrail", { "": "On free sides", none: "None" }),
          S.color("color", "Colour")
        );
        note = "The first edge you drew is where the stairs start. With a half turn, the first flight runs on the side of the first point and the landing is at the far end.";
      } else if (el.kind === "balcony" || el.kind === "opening") {
        if (el.kind === "balcony") schema.push(S.num("height", "Slab thickness", { step: 1, unit: "cm", helper: "Empty: 18 cm" }), S.color("color", "Colour"));
        schema.push(
          S.num("railing_height", "Railing height", { step: 5, unit: "cm", helper: "Empty: 100 cm" }),
          S.text("open_edges", "Sides without railing", { helper: "Numbers of the sides in drawing order, e.g. 1 or 1,3. Sides along a wall never get a railing." })
        );
        if (el.kind === "opening") note = "Cuts a hole into the floor of this level (for example the stairwell) and puts a railing around it.";
      } else {
        schema.push(S.color("color", "Colour"), S.num("height", "Height", { step: 5, unit: "cm", helper: "Empty: typical for the kind" }));
        if (el.points?.length === 2) schema.push(S.num("width", "Width", { step: 10, unit: "cm" }));
      }
      break;
    case "tree":
      schema = [
        S.num("r", "Crown radius", { step: 10, min: 20, unit: "cm" }),
        S.num("height", "Height", { step: 50, unit: "cm", helper: "Empty: automatic" }),
        S.color("color", "Colour"),
      ];
      break;
    case "column":
      schema = [
        S.num("size", "Diameter / width", { step: 5, min: 5, unit: "cm" }),
        S.select("shape", "Shape", { round: "Round", square: "Square" }),
        S.num("height", "Height", { step: 10, unit: "cm", helper: "Empty: up to the roof above, otherwise up to the ceiling" }),
        S.color("color", "Colour"),
      ];
      break;
    case "roof":
      schema = [
        S.select("style", "Style", ROOF_STYLES),
        S.num("pitch", "Pitch", { step: 1, min: 0, max: 75, unit: "°" }),
        S.num("overhang", "Overhang", { step: 5, min: 0, unit: "cm", helper: "How far the roof reaches past the outline on every side. Empty: 40 cm" }),
        S.text("overhang_sides", "Overhang per side", { helper: "Optional, in cm for the sides S1, S2 … shown on the plan, e.g. 40, 80, 40, 80 (eaves 40 cm, gable ends 80 cm). Sides left out use the overhang above." }),
        S.bool("rotate", "Turn ridge by 90°"),
        S.text("wall_edges", "Sides against a wall", { helper: "Hip and pyramid roofs: numbers of the sides (S1, S2 … on the plan) that run along a wall, e.g. 3. No slope rises from them (bay windows, lean-to roofs)." }),
        S.select("gutter", "Gutters", { "": "Along the eaves", none: "None" }),
        S.text("downpipes", "Downpipes at corners", { helper: "Corners (C1, C2 … on the plan) with a downpipe, e.g. 1, 3. Corners left out have none." }),
        S.color("gutter_color", "Gutter colour"),
        S.num("base", "Base height", { step: 10, unit: "cm", helper: `Empty: ${level.kind === "roof" ? "0" : level.height} cm above the level` }),
        S.num("opacity", "Opacity", { step: 0.1, min: 0.1, max: 1 }),
        S.color("color", "Colour"),
      ];
      note = "Gable roofs need exactly 4 corners. Hip roofs work on any convex outline: every side gets its own slope, except the sides against a wall. Pyramid roofs rise to one tip: in the middle of the sides against a wall (half a pyramid on a bay), otherwise in the centre.";
      break;
    case "label":
      schema = [S.text("text", "Text"), S.num("size", "Size", { step: 5, min: 5, unit: "cm" })];
      break;
    case "pv": {
      const roof = roofUnder(level, el);
      const count = pvModules(el, roof).length;
      schema = [
        S.text("name", "Name"),
        S.entity("entity", "Power sensor", POWER, "dl-power", { helper: "Production of this array (W or kW)" }),
        S.num("peak", "Module peak power", { step: 5, min: 1, unit: "Wp" }),
        S.num("module_w", "Module width", { step: 1, min: 20, unit: "cm" }),
        S.num("module_h", "Module length", { step: 1, min: 20, unit: "cm" }),
        S.bool("landscape", "Landscape orientation"),
        S.num("gap", "Gap", { step: 1, min: 0, unit: "cm" }),
        S.num("tilt", "Rack tilt", { step: 5, min: 0, max: 60, unit: "°", helper: "For flat roofs: modules on tilted racks" }),
        S.num("z", "Height", { step: 10, unit: "cm", helper: roof ? "Placed on the roof below automatically" : "Height above the level" }),
      ];
      note = `${count} modules · ${round((count * (el.peak || 420)) / 1000, 2)} kWp${roof ? " · on roof" : ""}. The first edge you drew is the module row direction (usually the eaves).`;
      break;
    }
    case "line":
      schema = [
        S.select("kind", "Medium", Object.fromEntries(Object.entries(LINE_KINDS).map(([k, v]) => [k, v.label]))),
        S.entity("entity", "Flow sensor", [{ domain: "sensor" }, { domain: "binary_sensor" }, { domain: "switch" }, { domain: "valve" }], "dl-all", {
          helper: "Power, flow rate or on/off; the sign sets the direction",
        }),
        S.num("max", "Value at full speed", { step: 100, min: 0 }),
        S.bool("invert", "Reverse direction"),
        S.bool("overhead", "Overhead line on poles"),
        ...(el.overhead
          ? [S.num("pole_height", "Pole height", { step: 50, min: 300, unit: "cm" })]
          : [S.num("z", "Height", { step: 10, unit: "cm", helper: "Negative values: underground" })]),
        S.num("width", "Thickness", { step: 1, min: 1, unit: "cm" }),
      ];
      note =
        "Flow runs in drawing direction for positive values. Line ends connect automatically to a device or an overhead-line pole within about 1 m. Double-click to finish drawing.";
      break;
    default:
      break;
  }
  const title = { wall: "Wall", room: "Room", door: "Door", window: "Window", device: "Device", shape: "Garden & surfaces", tree: "Tree", column: "Column", roof: "Roof", label: "Text", pv: "PV array", line: "Utility line" }[el.type];
  return [{ title, scope: "el", schema, note, actions: [...actions, ...common], closable: true }];
}

// ------------------------------------------------------------------ fallback renderer

function fallbackControl(item, value, p, secIdx) {
  const a = `data-sec="${secIdx}" data-name="${esc(item.name)}"`;
  const sel = item.selector;
  if (sel.boolean) {
    return `<label class="switchrow"><span>${esc(item.label)}</span><input type="checkbox" ${a} ${value ? "checked" : ""}></label>`;
  }
  let control;
  if (sel.number) {
    const n = sel.number;
    control = `<div class="tf"><input type="number" ${a} value="${value ?? ""}" step="${n.step ?? 1}" ${n.min !== undefined ? `min="${n.min}"` : ""} ${n.max !== undefined ? `max="${n.max}"` : ""}>${n.unit_of_measurement ? `<span class="unit">${esc(n.unit_of_measurement)}</span>` : ""}</div>`;
  } else if (sel.select) {
    control = `<select ${a}>${sel.select.options
      .map((o) => `<option value="${esc(o.value)}" ${String(value ?? "") === o.value ? "selected" : ""}>${esc(o.label)}</option>`)
      .join("")}</select>`;
  } else if (sel.area || sel.floor) {
    const src = sel.area ? p._areas : p._floors;
    const key = sel.area ? "area_id" : "floor_id";
    control = `<select ${a}><option value="">None</option>${Object.values(src || {})
      .sort((x, y) => x.name.localeCompare(y.name))
      .map((o) => `<option value="${esc(o[key])}" ${value === o[key] ? "selected" : ""}>${esc(o.name)}</option>`)
      .join("")}</select>`;
  } else if (sel.color_rgb) {
    control = `<div class="row"><input type="color" ${a} value="${esc(rgbToHex(value) || "#e7e1d6")}"><button class="ha-btn text small" data-action="clear-field" ${a}>Reset</button></div>`;
  } else if (sel.entity) {
    control = `<input type="text" list="${item.dl || "dl-all"}" ${a} value="${esc(value ?? "")}" spellcheck="false" placeholder="entity_id">`;
  } else {
    control = `<input type="text" ${a} value="${esc(value ?? "")}">`;
  }
  return `<label class="fld"><span class="flabel">${esc(item.label)}</span>${control}${item.helper ? `<span class="helper">${esc(item.helper)}</span>` : ""}</label>`;
}

export function renderFallbackForm(section, data, p, secIdx) {
  return section.schema.map((item) => fallbackControl(item, data[item.name], p, secIdx)).join("");
}

/** Read a value from a fallback input as ha-form would deliver it. */
export function fallbackValue(item, input) {
  const sel = item.selector;
  if (sel.boolean) return input.checked;
  if (sel.number) return input.value === "" ? undefined : parseFloat(input.value);
  if (sel.color_rgb) return hexToRgb(input.value);
  const v = input.value.trim();
  return v === "" ? undefined : v;
}

/** Datalists used by the fallback entity inputs. */
export function entityDatalists(hass) {
  const groups = { all: [], temp: [], hum: [], climate: [], motion: [], door: [], window: [], cover: [], lock: [], power: [], battery: [], weather: [] };
  for (const [eid, st] of Object.entries(hass?.states || {})) {
    const d = eid.split(".")[0];
    const dc = st.attributes.device_class;
    const opt = `<option value="${esc(eid)}">${esc(st.attributes.friendly_name || "")}</option>`;
    groups.all.push(opt);
    if ((d === "sensor" && dc === "temperature") || d === "climate") groups.temp.push(opt);
    if (d === "sensor" && dc === "humidity") groups.hum.push(opt);
    if (d === "sensor" && dc === "power") groups.power.push(opt);
    if (d === "weather") groups.weather.push(opt);
    if (d === "sensor" && dc === "battery") groups.battery.push(opt);
    if (d === "climate") groups.climate.push(opt);
    if (d === "binary_sensor" && ["motion", "occupancy", "presence"].includes(dc)) groups.motion.push(opt);
    if (d === "binary_sensor") groups.window.push(opt);
    if (d === "binary_sensor" && ["door", "garage_door", "opening", "window"].includes(dc)) groups.door.push(opt);
    if (d === "cover") {
      groups.cover.push(opt);
      groups.door.push(opt);
    }
    if (d === "lock") {
      groups.lock.push(opt);
      groups.door.push(opt);
    }
  }
  return Object.entries(groups)
    .map(([k, v]) => `<datalist id="dl-${k}">${v.join("")}</datalist>`)
    .join("");
}

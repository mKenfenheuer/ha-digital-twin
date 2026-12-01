// Device markers, their live state and the in-world effects (light glow,
// airflow, heat waves, camera cones, ...). Shared by the 2D and 3D views.

import {
  brightnessFactor,
  deviceVisual,
  domainOf,
  esc,
  isActive,
  isUnavailable,
  lightColor,
  round,
  stateOf,
  stateText,
  formatValue,
  powerWatts,
  numericState,
  unitOf,
} from "./model.js";
import * as I from "./icons.js";

const HEAT = "var(--state-climate-heat-color, #ff8100)";
const COOL = "var(--state-climate-cool-color, #2b9af9)";
const FAN = "var(--state-climate-fan_only-color, #00bcd4)";
const ACTIVE = "var(--state-active-color, #ff9800)";
const ALARM = "var(--error-color, #db4437)";

// Home Assistant state colours, so markers follow the user's theme.
const ACCENT = {
  switch: "var(--state-switch-active-color, var(--state-active-color, #ff9800))",
  fan: "var(--state-fan-active-color, #00bcd4)",
  motion: "var(--state-binary_sensor-active-color, var(--state-active-color, #ff9800))",
  contact: "var(--state-binary_sensor-active-color, var(--state-active-color, #ff9800))",
  smoke: ALARM,
  leak: ALARM,
  camera: ALARM,
  speaker: "var(--state-media_player-active-color, var(--state-active-color, #ff9800))",
  tv: "var(--state-media_player-active-color, var(--state-active-color, #ff9800))",
  sprinkler: "var(--state-valve-active-color, #039be5)",
  vacuum: "var(--state-vacuum-active-color, #009ac7)",
  blind: "var(--state-cover-active-color, #9c27b0)",
  generic: ACTIVE,
  thermostat: HEAT,
  solar_inverter: "var(--energy-solar-color, #ff9800)",
  meter_power: "var(--energy-grid-consumption-color, #488fc2)",
  meter_gas: "var(--energy-gas-color, #8e021b)",
  meter_water: "var(--energy-water-color, #00bcd4)",
  ev_charger: "var(--energy-grid-consumption-color, #488fc2)",
  heat_pump: HEAT,
  water_heater: HEAT,
};

const GRID_IMPORT = "var(--energy-grid-consumption-color, #488fc2)";
const GRID_EXPORT = "var(--energy-grid-return-color, #8353d1)";
const BATT_IN = "var(--energy-battery-in-color, #f06292)";
const BATT_OUT = "var(--energy-battery-out-color, #4db6ac)";

const HVAC_COLOR = { heat: HEAT, cool: COOL, fan: FAN };

const SENSOR_ICONS = {
  temperature: I.mdiThermometer,
  humidity: I.mdiWaterPercent,
  power: I.mdiFlash,
  energy: I.mdiFlash,
  illuminance: I.mdiBrightness5,
  pressure: I.mdiGauge,
};

/** The MDI icon for a device marker, following HA's state icons. */
export function iconFor(info) {
  const on = info.active;
  const st = info.st;
  const dc = st?.attributes?.device_class;
  switch (info.visual) {
    case "light":
      return on ? I.mdiLightbulbOn : I.mdiLightbulbOutline;
    case "led":
      return on ? I.mdiLedStripVariant : I.mdiLedStripVariantOff;
    case "switch":
      if (dc === "outlet") return I.mdiPowerSocketEu;
      return on ? I.mdiToggleSwitchOutline : I.mdiToggleSwitchOffOutline;
    case "fan":
      return on ? I.mdiFan : I.mdiFanOff;
    case "ac":
      return info.mode === "heat" ? I.mdiFire : info.mode === "cool" ? I.mdiSnowflake : I.mdiAirConditioner;
    case "radiator":
      if (info.mode === "heat") return I.mdiRadiator;
      return st?.state === "off" ? I.mdiRadiatorOff : I.mdiRadiatorDisabled;
    case "thermostat":
      return I.mdiThermostat;
    case "sensor":
      return SENSOR_ICONS[dc] || I.mdiEye;
    case "motion":
      return on ? I.mdiMotionSensor : I.mdiMotionSensorOff;
    case "contact":
      if (dc === "window") return on ? I.mdiWindowOpenVariant : I.mdiWindowClosedVariant;
      return on ? I.mdiDoorOpen : I.mdiDoorClosed;
    case "smoke":
      return on ? I.mdiSmokeDetectorAlert : I.mdiSmokeDetector;
    case "leak":
      return on ? I.mdiWaterAlert : I.mdiWater;
    case "camera":
      return I.mdiCctv;
    case "speaker":
      return st?.state === "off" ? I.mdiSpeakerOff : I.mdiSpeaker;
    case "tv":
      return on ? I.mdiTelevision : I.mdiTelevisionOff;
    case "lock":
      return on ? I.mdiLockOpenVariant : I.mdiLock;
    case "sprinkler":
      return I.mdiSprinklerVariant;
    case "vacuum":
      return I.mdiRobotVacuum;
    case "blind":
      return on ? I.mdiBlindsHorizontal : I.mdiBlindsHorizontalClosed;
    case "solar_inverter":
      return I.mdiSolarPower;
    case "battery": {
      if (info.mode === "charge") return I.mdiBatteryArrowUp;
      if (info.mode === "discharge") return I.mdiBatteryArrowDown;
      const soc = info.soc ?? 50;
      return soc > 70 ? I.mdiBatteryHigh : soc > 35 ? I.mdiBatteryMedium : soc > 10 ? I.mdiBatteryLow : I.mdiBatteryOutline;
    }
    case "grid":
      return info.mode === "import" ? I.mdiTransmissionTowerImport : info.mode === "export" ? I.mdiTransmissionTowerExport : I.mdiTransmissionTower;
    case "meter_power":
      return I.mdiMeterElectric;
    case "meter_gas":
      return I.mdiMeterGas;
    case "meter_water":
      return I.mdiWaterPump;
    case "ev_charger":
      return I.mdiEvStation;
    case "heat_pump":
      return I.mdiHeatPump;
    case "water_heater":
      return I.mdiWaterBoiler;
    default:
      return I.mdiCheckboxBlankCircleOutline;
  }
}

function hvacMode(st, visual) {
  if (!st) return null;
  const domain = domainOf(st.entity_id);
  const s = st.state;
  if (domain === "climate") {
    const action = st.attributes.hvac_action;
    if (action) {
      if (action === "heating" || action === "preheating" || action === "defrosting") return "heat";
      if (action === "cooling") return "cool";
      if (action === "fan" || action === "drying") return "fan";
      return null;
    }
    if (s === "heat") return "heat";
    if (s === "cool") return "cool";
    if (s === "fan_only" || s === "dry") return "fan";
    if (s === "heat_cool" || s === "auto") return visual === "ac" ? "cool" : "heat";
    return null;
  }
  if (domain === "water_heater") return s !== "off" && !isUnavailable(st) ? "heat" : null;
  if (domain === "fan") return s === "on" ? "fan" : null;
  if (s === "on") return visual === "ac" ? "cool" : "heat";
  return null;
}

/** Everything a renderer needs to know about one device element. */
export function deviceInfo(hass, el) {
  const st = stateOf(hass, el.entity);
  const visual = deviceVisual(el, st);
  const unavailable = !!el.entity && isUnavailable(st);
  const s = st?.state;
  let active = false;
  let color = ACCENT[visual] || ACTIVE;
  let mode = null;
  let label = null;
  switch (visual) {
    case "light":
    case "led":
      active = s === "on";
      color = lightColor(st);
      break;
    case "ac":
    case "radiator":
    case "thermostat":
      mode = hvacMode(st, visual);
      active = !!mode;
      color = HVAC_COLOR[mode] || color;
      if (st && st.attributes.current_temperature != null) {
        label = `${round(st.attributes.current_temperature)}°`;
      }
      break;
    case "fan":
      active = s === "on";
      mode = active ? "fan" : null;
      break;
    case "camera":
      active = s === "recording" || s === "streaming";
      break;
    case "speaker":
    case "tv":
      active = s === "playing" || (visual === "tv" && s === "on");
      break;
    case "lock":
      active = s === "unlocked" || s === "open" || s === "opening";
      color = active ? "var(--state-lock-unlocked-color, #db4437)" : "var(--state-lock-locked-color, #43a047)";
      break;
    case "sprinkler":
      active = s === "on" || s === "open" || s === "opening";
      break;
    case "vacuum":
      active = s === "cleaning" || s === "mowing" || s === "returning";
      break;
    case "blind": {
      const pos = st?.attributes?.current_position;
      active = s === "open" || s === "opening" || s === "closing";
      if (pos != null) label = `${pos}%`;
      break;
    }
    case "sensor":
    case "meter_power":
    case "meter_gas":
    case "meter_water":
      label = st ? stateText(hass, el.entity) : null;
      if (visual !== "sensor") active = (numericState(hass, el.entity) || 0) > 0 && !["kWh", "Wh", "m³", "L"].includes(unitOf(hass, el.entity));
      if (visual === "meter_power" && el.power_entity) {
        const w = powerWatts(hass, el.power_entity);
        active = Math.abs(w || 0) > 5;
        label = formatValue(w, "W");
      }
      break;
    case "solar_inverter": {
      const w = powerWatts(hass, el.entity);
      active = (w || 0) > 5;
      label = w == null ? null : formatValue(w, unitOf(hass, el.entity) === "kW" ? "W" : unitOf(hass, el.entity) || "W");
      break;
    }
    case "grid": {
      let w = powerWatts(hass, el.entity);
      if (w != null && el.invert) w = -w;
      mode = w > 5 ? "import" : w < -5 ? "export" : null;
      active = !!mode;
      color = mode === "export" ? GRID_EXPORT : GRID_IMPORT;
      if (w != null) label = `${mode === "export" ? "↑ " : mode === "import" ? "↓ " : ""}${formatValue(Math.abs(w), "W")}`;
      break;
    }
    case "battery": {
      const soc = numericState(hass, el.entity);
      let w = el.power_entity ? powerWatts(hass, el.power_entity) : null;
      if (w != null && el.invert) w = -w;
      mode = w > 5 ? "charge" : w < -5 ? "discharge" : null;
      active = !!mode || (soc ?? 0) > 0;
      color = mode === "discharge" ? BATT_OUT : BATT_IN;
      const bits = [];
      if (soc != null) bits.push(`${Math.round(soc)} %`);
      if (w != null && mode) bits.push(`${mode === "charge" ? "+" : "−"}${formatValue(Math.abs(w), "W")}`);
      label = bits.join(" · ") || null;
      return { st, visual, active: active && !unavailable, color, mode, label, unavailable, soc };
    }
    case "ev_charger": {
      const w = el.power_entity ? powerWatts(hass, el.power_entity) : powerWatts(hass, el.entity);
      active = w != null ? w > 5 : ["on", "charging"].includes(s);
      if (w != null) label = formatValue(w, "W");
      break;
    }
    case "heat_pump":
    case "water_heater": {
      if (domainOf(el.entity) === "climate" || domainOf(el.entity) === "water_heater") {
        mode = hvacMode(st, "radiator");
        active = !!mode;
        color = HVAC_COLOR[mode] || color;
        const t = st?.attributes?.current_temperature;
        if (t != null) label = `${round(t)}°`;
      } else {
        const w = powerWatts(hass, el.entity);
        active = w != null ? w > 5 : s === "on";
        mode = active ? "heat" : null;
        label = st ? stateText(hass, el.entity) : null;
      }
      break;
    }
    default:
      active = isActive(st);
  }
  if (unavailable) active = false;
  return { st, visual, active, color, mode, label, unavailable };
}

/** A marker of constant screen size `r` (in the current units) at x,y. */
export function markerSvg(info, el, x, y, r, opts = {}) {
  const k = r / 14;
  const classes = [
    "dt-dev",
    `v-${info.visual}`,
    info.active ? "on" : "off",
    info.unavailable ? "unavail" : "",
    opts.selected ? "sel" : "",
    !el.entity ? "unbound" : "",
  ].join(" ");
  const spin = info.active && (info.visual === "fan" || info.visual === "vacuum") ? ` dt-spin${info.visual === "vacuum" ? "-slow" : ""}` : "";
  let label = "";
  const text = opts.label ?? info.label;
  if (text) {
    const w = String(text).length * 6.6 + 12;
    label = `<g class="dt-pill" data-lbl="1" transform="translate(17,-9)"><rect width="${round(w, 1)}" height="18" rx="9"/><text x="${round(w / 2, 1)}" y="12.8">${esc(text)}</text></g>`;
  }
  return `<g class="${classes}" data-id="${el.id}" transform="translate(${round(x, 2)},${round(y, 2)}) scale(${round(k, 4)})" style="--c:${info.color}"><circle r="14" class="dt-dev-bg"/><g class="dt-icon${spin}"><path transform="translate(-9,-9) scale(.75)" d="${iconFor(info)}"/></g>${label}</g>`;
}

/** Sample a (rotated) ellipse in world space and project it. */
export function ellipsePoints(cx, cy, rx, ry, rotDeg, P, n = 36) {
  const a = (rotDeg * Math.PI) / 180;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const x = Math.cos(t) * rx;
    const y = Math.sin(t) * ry;
    pts.push(P(cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)));
  }
  return pts.map((p) => `${round(p[0], 1)},${round(p[1], 1)}`).join(" ");
}

/** Light glow on the floor. Returns "" when the light is off. */
export function glowSvg(info, el, P, defs, clipId) {
  if (!info.active || (info.visual !== "light" && info.visual !== "led")) return "";
  const b = brightnessFactor(info.st);
  const gid = `dtg_${el.id}`;
  defs.push(
    `<radialGradient id="${gid}"><stop offset="0" stop-color="${info.color}" stop-opacity="${round(0.85 * b, 2)}"/><stop offset="0.45" stop-color="${info.color}" stop-opacity="${round(0.4 * b, 2)}"/><stop offset="1" stop-color="${info.color}" stop-opacity="0"/></radialGradient>`
  );
  const r = el.radius || 300;
  const ry = info.visual === "led" ? r * 0.3 : r;
  const pts = ellipsePoints(el.x, el.y, r, ry, el.rotation || 0, P);
  const clip = clipId ? ` clip-path="url(#${clipId})"` : "";
  return `<polygon class="dt-glow" points="${pts}" fill="url(#${gid})"${clip}/>`;
}

function wavyPath(P, x, y, dx, dy, len, amp, waves) {
  // Wave along direction (dx,dy) starting at (x,y).
  const nx = -dy;
  const ny = dx;
  const steps = waves * 8;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * len;
    const o = Math.sin((i / steps) * waves * Math.PI * 2) * amp;
    pts.push(P(x + dx * t + nx * o, y + dy * t + ny * o));
  }
  return `M${pts.map((p) => `${round(p[0], 1)} ${round(p[1], 1)}`).join("L")}`;
}

/** In-world effects shown in live mode: airflow, heat, sound, alarms... */
export function effectsSvg(info, el, P) {
  if (info.unavailable) return "";
  const rot = ((el.rotation || 0) * Math.PI) / 180;
  const dx = Math.cos(rot);
  const dy = Math.sin(rot);
  const nx = -dy;
  const ny = dx;
  const out = [];
  const c = P(el.x, el.y);
  const ring = (cls, r, color) => {
    const pts = ellipsePoints(el.x, el.y, r, r, 0, P, 32);
    return `<polygon class="${cls}" points="${pts}" style="--c:${color};transform-origin:${round(c[0], 1)}px ${round(c[1], 1)}px"/>`;
  };
  switch (info.visual) {
    case "ac":
    case "fan":
    case "heat_pump":
      if (info.mode) {
        const len = info.visual === "fan" ? 160 : 280;
        for (const off of [-45, 0, 45]) {
          out.push(
            `<path class="dt-flow ${info.mode}" d="${wavyPath(P, el.x + nx * off + dx * 25, el.y + ny * off + dy * 25, dx, dy, len, 10, 3)}"/>`
          );
        }
      }
      break;
    case "radiator":
    case "thermostat":
      if (info.mode === "heat") {
        for (const off of [-30, 0, 30]) {
          out.push(
            `<path class="dt-heatwave" d="${wavyPath(P, el.x + nx * off + dx * 20, el.y + ny * off + dy * 20, dx, dy, 110, 6, 2)}"/>`
          );
        }
      } else if (info.mode === "cool") {
        for (const off of [-30, 0, 30]) {
          out.push(
            `<path class="dt-flow cool" d="${wavyPath(P, el.x + nx * off + dx * 20, el.y + ny * off + dy * 20, dx, dy, 200, 8, 3)}"/>`
          );
        }
      }
      break;
    case "camera": {
      const fov = ((el.fov || 70) * Math.PI) / 360;
      const range = el.radius || 450;
      const pts = [P(el.x, el.y)];
      for (let i = 0; i <= 12; i++) {
        const a = rot - fov + (2 * fov * i) / 12;
        pts.push(P(el.x + Math.cos(a) * range, el.y + Math.sin(a) * range));
      }
      out.push(
        `<polygon class="dt-fov${info.active ? " on" : ""}" points="${pts.map((p) => `${round(p[0], 1)},${round(p[1], 1)}`).join(" ")}"/>`
      );
      break;
    }
    case "motion":
      if (info.active) out.push(ring("dt-pulse", 120, info.color));
      break;
    case "contact":
      if (info.active) out.push(ring("dt-pulse", 60, info.color));
      break;
    case "smoke":
    case "leak":
      if (info.active) {
        out.push(ring("dt-alarm", 200, info.color));
        out.push(ring("dt-pulse", 200, info.color));
      }
      break;
    case "speaker":
    case "tv":
      if (info.active && info.visual === "speaker") {
        out.push(ring("dt-pulse slow", 110, info.color));
        out.push(ring("dt-pulse slow delay", 110, info.color));
      }
      if (info.active && info.visual === "tv") {
        const pts = [];
        const spread = Math.PI / 3;
        pts.push(P(el.x, el.y));
        for (let i = 0; i <= 8; i++) {
          const a = rot - spread / 2 + (spread * i) / 8;
          pts.push(P(el.x + Math.cos(a) * 220, el.y + Math.sin(a) * 220));
        }
        out.push(
          `<polygon class="dt-screen" points="${pts.map((p) => `${round(p[0], 1)},${round(p[1], 1)}`).join(" ")}"/>`
        );
      }
      break;
    case "sprinkler":
      if (info.active) {
        const r = el.radius || 300;
        out.push(`<polygon class="dt-spray" points="${ellipsePoints(el.x, el.y, r, r, 0, P, 40)}"/>`);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const p0 = P(el.x + Math.cos(a) * 25, el.y + Math.sin(a) * 25);
          const p1 = P(el.x + Math.cos(a) * r * 0.95, el.y + Math.sin(a) * r * 0.95);
          out.push(
            `<path class="dt-jet" style="animation-delay:${(i % 4) * -0.3}s" d="M${round(p0[0], 1)} ${round(p0[1], 1)}L${round(p1[0], 1)} ${round(p1[1], 1)}"/>`
          );
        }
      }
      break;
    default:
      break;
  }
  return out.join("");
}

/** Default mounting height of a device in 3D (cm above the level floor). */
export function defaultDeviceZ(visual, levelHeight) {
  const ceiling = Math.max(0, (levelHeight || 260) - 15);
  switch (visual) {
    case "light":
    case "smoke":
    case "motion":
    case "camera":
      return ceiling;
    case "ac":
      return Math.max(0, ceiling - 25);
    case "battery":
    case "heat_pump":
    case "water_heater":
    case "grid":
      return 0;
    case "radiator":
    case "leak":
    case "vacuum":
    case "sprinkler":
      return 20;
    default:
      return 110;
  }
}

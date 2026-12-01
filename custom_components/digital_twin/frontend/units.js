// Length units: lengths are stored in centimetres and shown metric (cm / m)
// or imperial (feet and inches), following Home Assistant's unit system unless
// the site settings say otherwise.

export const UNIT_SYSTEMS = {
  auto: "Like Home Assistant",
  metric: "Metric (m, cm)",
  imperial: "Imperial (ft, in)",
};

export function isImperial(hass, settings) {
  const choice = settings?.units || "auto";
  if (choice === "metric") return false;
  if (choice === "imperial") return true;
  return hass?.config?.unit_system?.length === "mi";
}

const INCH = 2.54;

/** "3.45 m" / "85 cm" or "11′ 4½″" / "8″". */
export function formatLength(cm, imperial) {
  if (cm == null || Number.isNaN(cm)) return "";
  if (!imperial) {
    return Math.abs(cm) < 100 ? `${Math.round(cm * 10) / 10} cm` : `${(cm / 100).toFixed(2)} m`;
  }
  const sign = cm < 0 ? "−" : "";
  let inches = Math.round((Math.abs(cm) / INCH) * 2) / 2;
  const ft = Math.floor(inches / 12);
  inches -= ft * 12;
  const inchText = `${Math.floor(inches)}${inches % 1 ? "½" : ""}″`;
  if (!ft) return `${sign}${inchText}`;
  return `${sign}${ft}′${inches ? ` ${inchText}` : ""}`;
}

const FACTORS = { mm: 0.1, cm: 1, m: 100, km: 100000, in: INCH, ft: 30.48, yd: 91.44 };

/**
 * Parse a length typed by the user, for example "3.45 m", "345cm", "3,45",
 * "11' 4\"", "11 ft 4 in" or "4.5ft". A number without unit uses `plainUnit`.
 * Returns centimetres, or null if the text is not a length.
 */
export function parseLength(text, plainUnit = "cm") {
  if (text == null) return null;
  if (typeof text === "number") return text * (FACTORS[plainUnit] || 1);
  let s = String(text).trim().toLowerCase().replace(/,/g, ".").replace(/[−–]/g, "-");
  if (!s) return null;
  s = s
    .replace(/[′’']/g, " ft ")
    .replace(/[″”"]|''/g, " in ")
    .replace(/½/g, ".5")
    .replace(/\b(feet|foot)\b/g, "ft")
    .replace(/\b(inches|inch)\b/g, "in")
    .replace(/\b(meters|metres|meter|metre)\b/g, "m")
    .replace(/\b(centimeters|centimetres)\b/g, "cm");
  const re = /(-?\d+(?:\.\d+)?)\s*(mm|cm|km|m|in|ft|yd)?/g;
  let total = 0;
  let found = false;
  let rest = s;
  let m;
  let last = null;
  while ((m = re.exec(s))) {
    found = true;
    const value = parseFloat(m[1]);
    // A bare number after feet means inches ("11' 4"), after metres centimetres.
    const unit = m[2] || (last === "ft" ? "in" : last === "m" ? "cm" : plainUnit);
    last = unit;
    total += value * (FACTORS[unit] ?? 1);
    rest = rest.replace(m[0], "");
  }
  if (!found || rest.replace(/\s+/g, "") !== "") return null;
  return total;
}

// Sun and moon positions and the moon phase for the home location.
// Low-precision formulas from "Astronomy Answers" (as also used by SunCalc);
// accurate to well under a degree, which is plenty for lighting a model.

const RAD = Math.PI / 180;
const DAY_MS = 86400000;
const J1970 = 2440588;
const J2000 = 2451545;
const OBLIQUITY = RAD * 23.4397;

const toDays = (date) => date.valueOf() / DAY_MS - 0.5 + J1970 - J2000;

const rightAscension = (l, b) =>
  Math.atan2(Math.sin(l) * Math.cos(OBLIQUITY) - Math.tan(b) * Math.sin(OBLIQUITY), Math.cos(l));
const declination = (l, b) =>
  Math.asin(Math.sin(b) * Math.cos(OBLIQUITY) + Math.cos(b) * Math.sin(OBLIQUITY) * Math.sin(l));
const azimuthOf = (H, phi, dec) => Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
const altitudeOf = (H, phi, dec) =>
  Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
const siderealTime = (d, lw) => RAD * (280.16 + 360.9856235 * d) - lw;

function refraction(h) {
  const a = Math.max(0, h);
  return 0.0002967 / Math.tan(a + 0.00312536 / (a + 0.08901179));
}

function sunCoords(d) {
  const M = RAD * (357.5291 + 0.98560028 * d);
  const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + RAD * 102.9372 + Math.PI;
  return { dec: declination(L, 0), ra: rightAscension(L, 0) };
}

function moonCoords(d) {
  const L = RAD * (218.316 + 13.176396 * d);
  const M = RAD * (134.963 + 13.064993 * d);
  const F = RAD * (93.272 + 13.22935 * d);
  const l = L + RAD * 6.289 * Math.sin(M);
  const b = RAD * 5.128 * Math.sin(F);
  return { ra: rightAscension(l, b), dec: declination(l, b), dist: 385001 - 20905 * Math.cos(M) };
}

/** Compass azimuth (degrees from north, clockwise) and elevation in degrees. */
function toCompass(az, alt) {
  return { azimuth: ((az / RAD + 180) % 360 + 360) % 360, elevation: alt / RAD };
}

export function sunPosition(date, lat, lon) {
  const lw = RAD * -lon;
  const phi = RAD * lat;
  const d = toDays(date);
  const c = sunCoords(d);
  const H = siderealTime(d, lw) - c.ra;
  return toCompass(azimuthOf(H, phi, c.dec), altitudeOf(H, phi, c.dec));
}

export function moonPosition(date, lat, lon) {
  const lw = RAD * -lon;
  const phi = RAD * lat;
  const d = toDays(date);
  const c = moonCoords(d);
  const H = siderealTime(d, lw) - c.ra;
  let h = altitudeOf(H, phi, c.dec);
  h += refraction(h);
  return toCompass(azimuthOf(H, phi, c.dec), h);
}

/** fraction: lit part 0..1; phase: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. */
export function moonIllumination(date) {
  const d = toDays(date);
  const s = sunCoords(d);
  const m = moonCoords(d);
  const sdist = 149598000;
  const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
  const inc = Math.atan2(sdist * Math.sin(phi), m.dist - sdist * Math.cos(phi));
  const angle = Math.atan2(
    Math.cos(s.dec) * Math.sin(s.ra - m.ra),
    Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra)
  );
  return { fraction: (1 + Math.cos(inc)) / 2, phase: 0.5 + (0.5 * inc * (angle < 0 ? -1 : 1)) / Math.PI };
}

/**
 * Sun and moon for the home: the sun from sun.sun when it has position
 * attributes, otherwise computed; the moon is always computed.
 */
export function skyState(hass, date = new Date()) {
  const lat = hass?.config?.latitude;
  const lon = hass?.config?.longitude;
  const hasLocation = typeof lat === "number" && typeof lon === "number";
  const sunEntity = hass?.states?.["sun.sun"];
  let sun = null;
  const se = parseFloat(sunEntity?.attributes?.elevation);
  const sa = parseFloat(sunEntity?.attributes?.azimuth);
  if (!Number.isNaN(se) && !Number.isNaN(sa)) sun = { azimuth: sa, elevation: se };
  else if (hasLocation) sun = sunPosition(date, lat, lon);
  const moon = hasLocation ? { ...moonPosition(date, lat, lon), ...moonIllumination(date) } : null;
  return { sun, moon, hasLocation };
}

/** SVG path of the lit part of the moon disc (radius r, centred on 0,0). */
export function moonPhasePath(phase, r) {
  const waxing = phase < 0.5;
  const k = Math.cos(2 * Math.PI * phase); // 1 new, -1 full
  const rx = Math.abs(k) * r;
  const bulgeRight = waxing ? k > 0 : k < 0;
  // Limb on the lit side (right when waxing), then back along the terminator.
  const limb = `M0 ${-r}A${r} ${r} 0 0 ${waxing ? 1 : 0} 0 ${r}`;
  const term = `A${rx.toFixed(2)} ${r} 0 0 ${bulgeRight ? 0 : 1} 0 ${-r}Z`;
  return limb + term;
}

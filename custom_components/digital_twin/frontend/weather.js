// Weather from a Home Assistant weather entity, reduced to what the views
// need: clouds, rain, snow, hail, fog, lightning and wind.

import * as I from "./icons.js";

export const CONDITIONS = {
  "clear-night": { label: "Clear", icon: I.mdiWeatherNight, clouds: 0 },
  sunny: { label: "Sunny", icon: I.mdiWeatherSunny, clouds: 0 },
  partlycloudy: { label: "Partly cloudy", icon: I.mdiWeatherPartlyCloudy, clouds: 0.45 },
  cloudy: { label: "Cloudy", icon: I.mdiWeatherCloudy, clouds: 0.85 },
  fog: { label: "Fog", icon: I.mdiWeatherFog, clouds: 0.6, fog: 0.85 },
  rainy: { label: "Rain", icon: I.mdiWeatherRainy, clouds: 0.85, rain: 0.5 },
  pouring: { label: "Heavy rain", icon: I.mdiWeatherPouring, clouds: 1, rain: 1 },
  lightning: { label: "Thunderstorm", icon: I.mdiWeatherLightning, clouds: 0.9, lightning: true },
  "lightning-rainy": { label: "Thunderstorm", icon: I.mdiWeatherLightningRainy, clouds: 1, rain: 0.85, lightning: true },
  snowy: { label: "Snow", icon: I.mdiWeatherSnowy, clouds: 0.85, snow: 0.6 },
  "snowy-rainy": { label: "Sleet", icon: I.mdiWeatherSnowyRainy, clouds: 0.9, snow: 0.35, rain: 0.35 },
  hail: { label: "Hail", icon: I.mdiWeatherHail, clouds: 0.9, hail: 0.7 },
  windy: { label: "Windy", icon: I.mdiWeatherWindy, clouds: 0.2, wind: 10 },
  "windy-variant": { label: "Windy", icon: I.mdiWeatherWindyVariant, clouds: 0.55, wind: 10 },
  exceptional: { label: "Exceptional", icon: I.mdiAlertCircleOutline, clouds: 0.5 },
};

const TO_MS = { "m/s": 1, "km/h": 1 / 3.6, mph: 0.44704, kn: 0.514444, "ft/s": 0.3048 };

export function weatherEntityId(hass, settings) {
  if (settings?.weather_entity) return settings.weather_entity;
  return Object.keys(hass?.states || {}).find((e) => e.startsWith("weather.")) || null;
}

/** Normalised weather, or null when there is no weather entity. */
export function weatherState(hass, settings) {
  const eid = weatherEntityId(hass, settings);
  const st = eid ? hass?.states?.[eid] : null;
  if (!st || st.state === "unavailable" || st.state === "unknown") return null;
  const def = CONDITIONS[st.state] || CONDITIONS.exceptional;
  const a = st.attributes;
  let clouds = def.clouds;
  if (typeof a.cloud_coverage === "number") clouds = Math.max(clouds * 0.5, a.cloud_coverage / 100);
  const speed = typeof a.wind_speed === "number" ? a.wind_speed * (TO_MS[a.wind_speed_unit] ?? 1 / 3.6) : 0;
  const wind = Math.max(speed, def.wind || 0);
  const snow = def.snow || 0;
  return {
    entity: eid,
    state: st,
    condition: st.state,
    label: def.label,
    icon: def.icon,
    temperature: a.temperature,
    unit: a.temperature_unit || "°C",
    clouds,
    rain: def.rain || 0,
    snow,
    hail: def.hail || 0,
    fog: def.fog || 0,
    lightning: !!def.lightning,
    wind,
    // Direction the wind blows towards (bearing is where it comes from).
    windTo: typeof a.wind_bearing === "number" ? (a.wind_bearing + 180) % 360 : 90,
    snowCover: snow > 0 ? (typeof a.temperature === "number" && a.temperature > 2 ? 0.35 : 0.8) : 0,
  };
}

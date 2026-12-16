/**
 * Current-conditions orchestrator.
 *
 * Combines three sources for the "current conditions" card, nearest first:
 *
 *   - Weather Underground (KRICRANS68) — the EYC station itself: temperature,
 *     wind, humidity, dew point, pressure, precipitation. Preferred when online
 *     (not offline, stale or frozen; see wunderground.js).
 *   - NOAA Providence Visibility (STB, 8453662) — under a mile from EYC, on
 *     the water: air temperature, humidity, wind and pressure. Used for those readings when WU is unavailable.
 *   - NWS (KPVD, T.F. Green Airport) — about 4 miles southwest, inland. Always the
 *     source of the sky condition, icon and text description (neither station
 *     above reports them), and the last fallback for each reading.
 *
 * Strategy: favor WU's local numbers, borrowing the sky condition and
 * description from NWS. If WU is unavailable, take each reading STB provides
 * from STB and the rest from NWS. If NWS is also unavailable, leave the sky
 * condition null; the frontend renders a neutral icon.
 */

import { getConditions as getNwsConditions } from './nws.js';
import { getWuConditions } from './wunderground.js';
import { provVisCacher } from './stations.js';
import { STATION_PROVIDENCE_VIS } from './noaa.js';
import { nowLocal } from './dates.js';

/** STB readings older than this are ignored (NOAA reports every 6 min). */
const STB_MAX_AGE_MS = 30 * 60 * 1000;

/** Tolerance for a NOAA timestamp a little ahead of our clock. */
const STB_CLOCK_SKEW_MS = 5 * 60 * 1000;

const KNOTS_TO_MPH = 1.150779;
const MB_TO_INHG = 0.0295300;

// ── Derived readings ───────────────────────────────────────────────────────

/**
 * Feels-like temperature (°F), as NWS defines it: wind chill at or below
 * 50°F with wind of at least 3 mph, heat index at or above 80°F, otherwise
 * the air temperature.
 *
 * @param {number} tempF
 * @param {number | null} windMph
 * @param {number | null} humidity  relative humidity, %
 * @returns {number}
 */
export function feelsLikeF(tempF, windMph, humidity) {
  if (tempF <= 50 && windMph != null && windMph >= 3) {
    const v = windMph ** 0.16;
    return 35.74 + 0.6215 * tempF - 35.75 * v + 0.4275 * tempF * v;
  }
  if (tempF >= 80 && humidity != null) return heatIndexF(tempF, humidity);
  return tempF;
}

/** NWS heat index (°F): Steadman's simple form, else Rothfusz with adjustments. */
function heatIndexF(t, rh) {
  const simple = 0.5 * (t + 61 + (t - 68) * 1.2 + rh * 0.094);
  if ((simple + t) / 2 < 80) return simple;
  let hi = -42.379 + 2.04901523 * t + 10.14333127 * rh
    - 0.22475541 * t * rh - 0.00683783 * t * t - 0.05481717 * rh * rh
    + 0.00122874 * t * t * rh + 0.00085282 * t * rh * rh
    - 0.00000199 * t * t * rh * rh;
  if (rh < 13 && t >= 80 && t <= 112) {
    hi -= ((13 - rh) / 4) * Math.sqrt((17 - Math.abs(t - 95)) / 17);
  } else if (rh > 85 && t >= 80 && t <= 87) {
    hi += ((rh - 85) / 10) * ((87 - t) / 5);
  }
  return hi;
}

/** Dew point (°F) from temperature (°F) and relative humidity (%), Magnus form. */
export function dewPointF(tempF, humidity) {
  if (!(humidity > 0)) return null;
  const c = (tempF - 32) * 5 / 9;
  const a = 17.625;
  const b = 243.04;
  const g = Math.log(humidity / 100) + (a * c) / (b + c);
  return ((b * g) / (a - g)) * 9 / 5 + 32;
}

// ── NOAA Providence Visibility (STB) ───────────────────────────────────────

/**
 * Milliseconds for an Eastern-naive NOAA time ("YYYY-MM-DDTHH:MM"). Parsed as
 * if UTC: wrong by the Eastern offset, but identically for every timestamp,
 * so differences between two of them are right.
 */
function naiveMs(t) {
  return Date.parse(`${String(t).replace(' ', 'T')}Z`);
}

/** Number(v), but missing or empty (NOAA sends "" for a gap) → NaN. */
function num(v) {
  return v == null || v === '' ? NaN : Number(v);
}

/** The newest observation with a usable `field`, if recent enough; else null. */
function latest(obs, field, nowMs) {
  for (let i = (obs?.length ?? 0) - 1; i >= 0; i--) {
    const o = obs[i];
    if (!Number.isFinite(num(o[field]))) continue;
    const age = nowMs - naiveMs(o.time);
    return age <= STB_MAX_AGE_MS && age >= -STB_CLOCK_SKEW_MS ? o : null;
  }
  return null;
}

/**
 * Normalize STB observations into the conditions shape, with only the
 * readings STB actually has (recent and non-empty), so a caller can spread it
 * over NWS. Wind in knots, pressure in inHg (matching WU). Feels-like and dew
 * point are derived from STB's own readings, never mixed with KPVD's.
 *
 * @param {{ air_temperature?: object[], humidity?: object[], wind?: object[],
 *   air_pressure?: object[] }} products  StationCache observations
 * @param {string} now  current Eastern-naive time (nowLocal())
 * @returns {object | null}  null when STB has no usable reading
 */
export function summarizeStb(products, now) {
  const nowMs = naiveMs(now);
  const temp = latest(products.air_temperature, 'v', nowMs);
  const hum = latest(products.humidity, 'v', nowMs);
  const wind = latest(products.wind, 's', nowMs);
  const pres = latest(products.air_pressure, 'v', nowMs);
  if (!temp && !hum && !wind && !pres) return null;

  const out = { stationId: STATION_PROVIDENCE_VIS };
  const humidity = hum ? num(hum.v) : null;
  const windKt = wind ? num(wind.s) : null;

  if (hum) out.humidity = humidity;
  if (wind) {
    out.windSpeed = windKt;
    const gust = num(wind.g);
    const dir = num(wind.d);
    out.windGust = Number.isFinite(gust) ? gust : null;
    out.windDirection = Number.isFinite(dir) ? dir : null;
  }
  if (pres) out.pressure = num(pres.v) * MB_TO_INHG;
  if (temp) {
    const t = num(temp.v);
    out.timestamp = temp.time; // Eastern-naive, like the NOAA endpoints
    out.temperature = t;
    out.feelsLike = feelsLikeF(t, windKt == null ? null : windKt * KNOTS_TO_MPH, humidity);
    if (humidity != null) out.dewPoint = dewPointF(t, humidity);
  }
  return out;
}

/** STB's current readings, or null. Product failures are tolerated singly. */
async function getStbConditions() {
  const names = ['air_temperature', 'humidity', 'wind', 'air_pressure'];
  const settled = await Promise.allSettled(names.map((p) => provVisCacher.getData(p)));
  const products = {};
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') products[names[i]] = r.value;
    else console.error(`[conditions] STB ${names[i]} fetch failed:`, r.reason?.message);
  });
  return summarizeStb(products, nowLocal());
}

// ── Orchestration ──────────────────────────────────────────────────────────

/**
 * Return merged current conditions: WU, else STB over NWS.
 *
 * @returns {Promise<object>}
 * @throws if no source is available.
 */
export async function getCurrentConditions() {
  // Fetch all in parallel; each is independently cached. Tolerate any
  // failing — the whole point is graceful degradation.
  const [nwsSettled, wuSettled, stbSettled] = await Promise.allSettled([
    getNwsConditions(),
    getWuConditions(),
    getStbConditions(),
  ]);

  const nws = nwsSettled.status === 'fulfilled' ? nwsSettled.value : null;
  const wu = wuSettled.status === 'fulfilled' ? wuSettled.value : null;
  const stb = stbSettled.status === 'fulfilled' ? stbSettled.value : null;

  if (nwsSettled.status === 'rejected') {
    console.error('[conditions] NWS fetch failed:', nwsSettled.reason);
  }
  if (wuSettled.status === 'rejected') {
    console.error('[conditions] WU fetch failed:', wuSettled.reason);
  }
  if (stbSettled.status === 'rejected') {
    console.error('[conditions] STB fetch failed:', stbSettled.reason);
  }

  if (!nws && !wu && !stb) {
    throw new Error('No conditions available from WU, NOAA or NWS');
  }

  // The sky condition always comes from NWS. Without it, leave condition null
  // (the frontend renders a neutral icon) rather than asserting 'skc' (clear),
  // which would show a sunny sky during real weather.
  const sky = {
    condition: nws?.condition ?? null,
    timeOfDay: nws?.timeOfDay ?? 'day',
    textDescription: nws?.textDescription ?? '',
  };

  // WU online → its local numbers win (spread so new WU fields pass through).
  if (wu) return { ...wu, ...sky };

  // WU unavailable → each reading STB has, over NWS for the rest.
  if (stb) return { ...nws, ...stb, ...sky, source: 'noaa' };
  return { ...nws, source: 'nws' };
}

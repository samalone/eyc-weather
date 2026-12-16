/**
 * Shared NOAA observation caches, one per station.
 *
 * Several routes read the same station (the wind compass, recalibration and
 * the conditions fallback all use Providence Visibility), so the caches live
 * here rather than in server.js: one cache, one NOAA fetch per TTL.
 */

import { STATION_PROVIDENCE_VIS, STATION_PROVIDENCE } from './noaa.js';
import { StationCache } from './cache.js';

/** Providence Visibility (STB) — meteorological observations */
export const provVisCacher = new StationCache(STATION_PROVIDENCE_VIS, [
  'wind',
  'visibility',
  'air_temperature',
  'air_pressure',
  'humidity',
]);

/** Providence — water level observations (25h window for tide graph) */
export const provCacher = new StationCache(STATION_PROVIDENCE, ['water_level'], {
  productParams: { water_level: { datum: 'MLLW' } },
  windowHours: '25',
});

/** Station id → cache, for the generic observations route. */
export const stationCaches = new Map([
  [STATION_PROVIDENCE_VIS, provVisCacher],
  [STATION_PROVIDENCE, provCacher],
]);

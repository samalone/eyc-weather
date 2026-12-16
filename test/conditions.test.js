import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeStb, mergeFallback, feelsLikeF, dewPointF } from '../src/conditions.js';
import { easternToMs } from '../src/dates.js';

const near = (a, b, tol = 0.5) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

// StationCache shape: Eastern wall-clock `time`, NOAA string fields.
const NOW = Date.parse('2026-12-16T09:00Z'); // 04:00 EST
const stb = {
  air_temperature: [{ time: '2026-12-16T03:48', v: '55.9' }, { time: '2026-12-16T03:54', v: '56.7' }],
  humidity: [{ time: '2026-12-16T03:54', v: '99.0' }],
  wind: [{ time: '2026-12-16T03:54', s: '6.8', d: '4.0', dr: 'N', g: '10.11' }],
  air_pressure: [{ time: '2026-12-16T03:54', v: '1000.3' }],
};

// What nws.js returns for KPVD (no dew point, direction or pressure).
const kpvd = {
  timestamp: '2026-12-16T08:40:00+00:00', temperature: 57.2, feelsLike: 57.2,
  humidity: 94, windSpeed: 4, windGust: null, textDescription: 'Fog/Mist',
  timeOfDay: 'night', condition: 'fog',
};

test('summarizes the newest STB readings', () => {
  const c = summarizeStb(stb, NOW);
  assert.equal(c.temperature, 56.7);
  assert.equal(c.timestamp, '2026-12-16T08:54:00.000Z');
  assert.equal(c.humidity, 99);
  assert.equal(c.windSpeed, 6.8);
  assert.equal(c.windGust, 10.11);
  assert.equal(c.windDirection, 4);
  near(c.pressure, 29.54, 0.01);
});

test('omits stale or empty readings so NWS can fill them', () => {
  const c = summarizeStb({
    air_temperature: [{ time: '2026-12-16T03:54', v: '' }, { time: '2026-12-16T03:20', v: '50' }],
    humidity: [{ time: '2026-12-16T03:24', v: '80' }],
    wind: [{ time: '2026-12-16T03:54', s: '5', d: '', g: '' }],
  }, NOW);
  assert.equal(c.temperature, undefined); // 40 min old
  assert.equal(c.humidity, undefined);
  assert.equal(c.windSpeed, 5);
  assert.equal(c.windDirection, null);
  assert.equal(c.windGust, null);
});

test('null when STB has nothing usable', () => {
  assert.equal(summarizeStb({}, NOW), null);
  assert.equal(summarizeStb({ wind: [{ time: '2026-12-15T22:00', s: '9' }] }, NOW), null);
});

test('readings stay fresh across daylight-saving changes', () => {
  // Spring forward: 01:54 EST is 11 minutes before 03:05 EDT.
  const spring = Date.parse('2026-03-08T07:05Z');
  assert.equal(summarizeStb({ air_temperature: [{ time: '2026-03-08T01:54', v: '40' }] }, spring)?.temperature, 40);
  // Fall back: at 01:30 EST, a 01:24 reading is 6 minutes old, not 66.
  const fall = Date.parse('2026-11-01T06:30Z');
  assert.equal(summarizeStb({ air_temperature: [{ time: '2026-11-01T01:24', v: '45' }] }, fall)?.temperature, 45);
});

test('easternToMs converts wall-clock times to instants', () => {
  assert.equal(easternToMs('2026-12-16 04:00'), Date.parse('2026-12-16T09:00Z'));
  assert.equal(easternToMs('2026-07-01T12:00'), Date.parse('2026-07-01T16:00Z'));
});

test('STB readings win over KPVD, credited to STB', () => {
  const c = mergeFallback(kpvd, summarizeStb(stb, NOW));
  assert.equal(c.source, 'noaa');
  assert.equal(c.stationId, '8453662');
  assert.equal(c.temperature, 56.7);
  assert.equal(c.feelsLike, 56.7); // too warm for wind chill
  near(c.dewPoint, 56.5, 0.2);
  assert.equal(c.windSpeed, 6.8);
  assert.equal(c.condition, 'fog'); // sky fields pass through from NWS
});

test('feels-like uses KPVD wind when STB has none', () => {
  const cold = summarizeStb({ air_temperature: [{ time: '2026-12-16T03:54', v: '30' }] }, NOW);
  const c = mergeFallback({ ...kpvd, windSpeed: 13 }, cold); // 13 kt ≈ 15 mph
  assert.equal(c.temperature, 30);
  near(c.feelsLike, 19, 0.5);
});

test('KPVD keeps the card when STB has no temperature', () => {
  const humidOnly = summarizeStb({ humidity: [{ time: '2026-12-16T03:54', v: '80' }] }, NOW);
  const c = mergeFallback(kpvd, humidOnly);
  assert.equal(c.source, 'nws');
  assert.equal(c.stationId, undefined);
  assert.equal(c.temperature, 57.2);
  assert.equal(c.feelsLike, 57.2);
  assert.equal(c.humidity, 80);
  assert.deepEqual(mergeFallback(kpvd, null), { ...kpvd, source: 'nws' });
});

test('feels-like follows the NWS wind chill and heat index', () => {
  near(feelsLikeF(30, 15, 50), 19.0, 0.5); // NWS wind chill chart: 19°F
  near(feelsLikeF(90, 5, 60), 100, 1);     // NWS heat index chart: 100°F
  assert.equal(feelsLikeF(30, 2, 50), 30); // calm: no wind chill
  assert.equal(feelsLikeF(65, 20, 90), 65);
});

test('dew point', () => {
  near(dewPointF(68, 50), 48.6, 0.3);
  assert.equal(dewPointF(68, 0), null);
});

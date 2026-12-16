import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeStb, feelsLikeF, dewPointF } from '../src/conditions.js';

const near = (a, b, tol = 0.5) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

// StationCache shape: Eastern-naive `time`, NOAA string fields.
const NOW = '2026-12-16T04:00';
const stb = {
  air_temperature: [{ time: '2026-12-16T03:48', v: '55.9' }, { time: '2026-12-16T03:54', v: '56.7' }],
  humidity: [{ time: '2026-12-16T03:54', v: '99.0' }],
  wind: [{ time: '2026-12-16T03:54', s: '6.8', d: '4.0', dr: 'N', g: '10.11' }],
  air_pressure: [{ time: '2026-12-16T03:54', v: '1000.3' }],
};

test('summarizes the newest STB readings', () => {
  const c = summarizeStb(stb, NOW);
  assert.equal(c.stationId, '8453662');
  assert.equal(c.temperature, 56.7);
  assert.equal(c.feelsLike, 56.7); // too warm for wind chill
  assert.equal(c.humidity, 99);
  assert.equal(c.windSpeed, 6.8);
  assert.equal(c.windGust, 10.11);
  assert.equal(c.windDirection, 4);
  near(c.pressure, 29.54, 0.01);
  near(c.dewPoint, 56.5, 0.2);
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
  assert.equal(c.feelsLike, undefined);
});

test('null when STB has nothing usable', () => {
  assert.equal(summarizeStb({}, NOW), null);
  assert.equal(summarizeStb({ wind: [{ time: '2026-12-15T22:00', s: '9' }] }, NOW), null);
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

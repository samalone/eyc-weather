import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectFrozen } from '../src/wunderground.js';

/** An hourly/7day record with the given outdoor readings. */
function hour(temp, hum, wind, gust, dir) {
  return {
    humidityAvg: hum,
    winddirAvg: dir,
    imperial: { tempAvg: temp, windspeedAvg: wind, windgustHigh: gust },
  };
}

/** An observations/current record with the given outdoor readings. */
function current(temp, hum, wind, gust, dir) {
  return {
    humidity: hum,
    winddir: dir,
    imperial: { temp, windSpeed: wind, windGust: gust, pressure: 29.44 },
  };
}

// The real KRICRANS68 failure: the same outdoor reading every hour since
// 2026-09-29, while the console's barometer kept changing.
const frozenDay = Array.from({ length: 24 }, () => hour(60.3, 99, 7, 7, 203));

test('flags a sensor repeating the same reading for hours', () => {
  assert.equal(detectFrozen(frozenDay, current(60.3, 99, 7, 7, 203)), true);
});

test('recovers as soon as the current reading changes', () => {
  assert.equal(detectFrozen(frozenDay, current(56.7, 92, 8, 12, 10)), false);
});

test('tolerates a few steady hours from a working sensor', () => {
  // Seen on 2026-09-28: three identical hourly summaries in a row.
  const recs = [
    hour(58.2, 99, 15.2, 20, 126), hour(57.7, 99, 12.6, 20, 124),
    hour(57.5, 99, 11.6, 20, 119),
    hour(57.6, 99, 12, 17, 113), hour(57.6, 99, 12, 17, 113),
    hour(57.6, 99, 12, 17, 113),
  ];
  assert.equal(detectFrozen(recs, current(57.6, 99, 12, 17, 113)), false);
});

test('any one changing field means the sensor is live', () => {
  const recs = frozenDay.slice(0, 5).concat(hour(60.3, 99, 7, 9, 203));
  assert.equal(detectFrozen(recs, current(60.3, 99, 7, 7, 203)), false);
});

test('never flags with too little or missing history', () => {
  const cur = current(60.3, 99, 7, 7, 203);
  assert.equal(detectFrozen(null, cur), false);
  assert.equal(detectFrozen([], cur), false);
  assert.equal(detectFrozen(frozenDay.slice(0, 5), cur), false);
});

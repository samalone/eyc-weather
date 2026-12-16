/**
 * Shared date/time helpers for Eastern-local timestamps.
 *
 * NOAA returns times in US-Eastern local time (lst_ldt), and the
 * frontend displays everything in Eastern.  These helpers ensure the
 * server produces correct Eastern dates/times regardless of the
 * system timezone (important when running in Docker/UTC).
 */

/** IANA timezone for all local-time operations. */
export const TZ = 'America/New_York';

/**
 * Format a Date as "YYYY-MM-DDTHH:MM" in America/New_York,
 * matching the NOAA local-time timestamp format.
 */
export function toLocalIso(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type) => parts.find((p) => p.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

/**
 * Return the Eastern-local date string "YYYY-MM-DD" for a Date object.
 */
export function toLocalDate(date) {
  return toLocalIso(date).slice(0, 10);
}

/**
 * Format a Date as "YYYYMMDD" in America/New_York (for NOAA API params).
 */
export function toNoaaDate(date) {
  return toLocalDate(date).replace(/-/g, '');
}

/**
 * Return the current time as a local ISO string for comparison.
 */
export function nowLocal() {
  return toLocalIso(new Date());
}

/**
 * Convert an Eastern wall-clock time ("YYYY-MM-DDTHH:MM", as NOAA's lst_ldt
 * gives it; a space separator or seconds are tolerated) to the instant it
 * names, in epoch milliseconds, correctly on either side of a DST change.
 *
 * In the repeated hour when clocks fall back, the time names two instants;
 * the one nearer `ref` wins, which for a fresh observation is the right one.
 *
 * @param {string} naive
 * @param {number} [ref]  epoch ms to disambiguate against (default now)
 * @returns {number} epoch ms, or NaN if unparseable
 */
export function easternToMs(naive, ref = Date.now()) {
  const wall = String(naive).replace(' ', 'T').slice(0, 16);
  const asUtc = Date.parse(`${wall}Z`);
  if (Number.isNaN(asUtc)) return NaN;
  // Eastern is UTC−5 (EST) or UTC−4 (EDT): keep the offsets that round-trip.
  const hits = [4, 5]
    .map((h) => asUtc + h * 3600e3)
    .filter((ms) => toLocalIso(new Date(ms)) === wall);
  if (!hits.length) return asUtc + 5 * 3600e3; // in the spring-forward gap
  return hits.reduce((a, b) => (Math.abs(b - ref) < Math.abs(a - ref) ? b : a));
}

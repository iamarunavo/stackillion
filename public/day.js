// The game day is the date in New York, for the server and the page alike.
const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The game day at `ms`, as YYYY-MM-DD. */
export function dayAt(ms) {
  const { year, month, day } = Object.fromEntries(parts.formatToParts(ms).map(p => [p.type, p.value]));
  return `${year}-${month}-${day}`;
}

/** When the game day `date` ends, in ms. */
export function dayEnd(date) {
  const midnightUtc = Date.parse(date) + 86_400_000;
  const next = new Date(midnightUtc).toISOString().slice(0, 10);
  // New York is 4 or 5 hours behind UTC, depending on the time of year.
  return [4, 5].map(h => midnightUtc + h * 3_600_000).find(ms => dayAt(ms) === next);
}

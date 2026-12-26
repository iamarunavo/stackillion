// Request limits per visitor (in memory: one server instance) and the daily budget of outside judge calls.
export const DAILY_CAP = 300;
/**
 * Vetting stops once the day's calls, players' included, reach this. A vetted prompt takes one call per provider, so it uses
 * at most about 20 of the 100 daily requests Groq's free tier gives the main model.
 */
export const VET_CAP = 40;

export function createLimiter({ now = Date.now } = {}) {
  const hits = new Map();
  let swept = 0;
  return {
    /** Counts one request for `key` and says whether it fits in `limit` requests per `windowMs`. */
    allow(key, limit, windowMs) {
      const t = now();
      if (t - swept > 60_000) {
        swept = t;
        for (const [k, entry] of hits) if (t - entry.times.at(-1) >= entry.windowMs) hits.delete(k);
      }
      const entry = hits.get(key) ?? { windowMs, times: [] };
      entry.times = entry.times.filter(at => t - at < windowMs);
      if (entry.times.length >= limit) return false;
      entry.times.push(t);
      hits.set(key, entry);
      return true;
    },
  };
}

/** Outside calls spent today (UTC), stored in the cache table so a restart keeps the count. */
export function createBudget({ db, now = Date.now, cap }) {
  const read = db.prepare('SELECT value FROM cache WHERE key = ?');
  const write = db.prepare('INSERT OR REPLACE INTO cache (key, value, fetched_at) VALUES (?, ?, ?)');
  const key = () => `judge-calls:${new Date(now()).toISOString().slice(0, 10)}`;
  const used = () => Number(read.get(key())?.value ?? 0);
  return { cap, used, spend: (n = 1) => write.run(key(), String(used() + n), now()) };
}

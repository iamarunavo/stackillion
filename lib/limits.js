// Request limits per visitor (in memory: one server instance) and the daily budget of outside judge calls.
import { dayAt } from '../public/day.js';

export const DAILY_CAP = 300;
/**
 * Vetting stops once the day's answered calls, players' included, reach this. With two providers answering, that is
 * about 20 Groq requests, out of the 100 a day its free tier allows per model.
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

/** Outside calls spent in the current game day, stored in the cache table so a restart keeps the count. */
export function createBudget({ db, now = Date.now, cap }) {
  const read = db.prepare('SELECT value FROM cache WHERE key = ?');
  const write = db.prepare('INSERT OR REPLACE INTO cache (key, value, fetched_at) VALUES (?, ?, ?)');
  const key = () => `judge-calls:${dayAt(now())}`;
  const used = () => Number(read.get(key())?.value ?? 0);
  return { cap, used, spend: (n = 1) => write.run(key(), String(used() + n), now()) };
}

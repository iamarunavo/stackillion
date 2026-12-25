// Matching and scoring rules. No I/O, so it is easy to test.
export const TIER_POINTS = [10, 30, 60, 85, 100];
/** Joke or predictable "clever" answers (flagged by the judge) score this instead of their tier. */
export const CLEVER_POINTS = 15;
/** Names both models must give for a prompt to be playable, and for its key to count as full. */
export const MIN_AGREED = 12;
/** The lowest tier for an answer missing from a key with at least `MIN_AGREED` names both models gave. */
export const OFF_KEY_FLOOR = 3;
const LEVELS = [10, 30, 60, 85, 100];

/** Snaps a blended score to the nearest level, as Krillion's table does. 15 is only for "too clever" answers. */
export function snapToTier(points, clever = false) {
  const levels = clever ? [10, CLEVER_POINTS, 30, 60, 85, 100] : LEVELS;
  return levels.reduce((best, l) => Math.abs(l - points) < Math.abs(best - points) ? l : best);
}

export const normalize = s => String(s).trim().toLowerCase()
  .replace(/^(git|the)\s+/, '')
  .replace(/^<\s*\/?|\s*\/?>$/g, '')
  .replace(/^\./, '')
  .replace(/\s+/g, ' ');

/** One key for every way of writing an answer: "git rebase" and "Rebase", "Dijkstra's algorithm" and "Dijkstra". */
export function answerKey(name) {
  const base = normalize(String(name).replace(/['’]s\b/gi, ''));
  return squash(base.replace(/\s+algorithms?$/, '') || base);
}

/** Lowercase, no spaces, hyphens, underscores or dots (`+` and `#` stay). A trailing plural s is dropped on long keys. */
export function squash(s) {
  const k = normalize(s).replace(/[\s\-_.]+/g, '');
  return k.length >= 6 && k.endsWith('s') ? k.slice(0, -1) : k;
}

/**
 * The tier of a valid answer. `entry` is its answer-key row, if it has one, and `agreed` is how many
 * of the prompt's key names both models gave. Returns undefined when nobody rated the answer.
 */
export function keyedTier(entry, judgeTier, agreed) {
  if (entry?.models === 2) return entry.tier;
  if (entry) return judgeTier ? Math.round((entry.tier + judgeTier) / 2) : entry.tier;
  return judgeTier && agreed >= MIN_AGREED ? Math.max(judgeTier, OFF_KEY_FLOOR) : judgeTier;
}

/**
 * Blends the starting score with what players actually answered.
 * `count` is how often this answer was given, `top` the most common answer's count,
 * `total` all accepted answers for the prompt.
 */
export function blend(base, count = 0, top = 0, total = 0, weight = 25) {
  if (!total || !top) return base;
  const crowd = 100 - 90 * (count / top);
  return Math.round((base * weight + crowd * total) / (weight + total));
}

/** 100 downloads or fewer scores 100; a hundred million or more scores 10. */
export function packageBase(downloads) {
  if (downloads == null) return 40; // service unavailable: neutral score
  const exp = Math.log10(Math.max(downloads, 1));
  return Math.round(Math.min(100, Math.max(10, 100 - (exp - 2) * 15)));
}

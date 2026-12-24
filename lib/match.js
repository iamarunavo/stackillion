// Matching and scoring rules. No I/O, so it is easy to test.
export const TIER_POINTS = [10, 30, 60, 85, 100];
/** Joke or predictable "clever" answers (flagged by the judge) score this instead of their tier. */
export const CLEVER_POINTS = 15;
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

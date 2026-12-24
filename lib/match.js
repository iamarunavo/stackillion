// Matching and scoring rules. No I/O, so it is easy to test.
export const TIER_POINTS = [10, 30, 60, 85, 100];
/** Joke or predictable "clever" answers (tagged `clever` in the lists) score this instead of their tier. */
export const CLEVER_POINTS = 15;
const LEVELS = [10, 30, 60, 85, 100];

/** Snaps a blended score to the nearest level, as Krillion's table does. 15 is only for "too clever" answers. */
export function snapToTier(points, clever = false) {
  const levels = clever ? [10, CLEVER_POINTS, 30, 60, 85, 100] : LEVELS;
  return levels.reduce((best, l) => Math.abs(l - points) < Math.abs(best - points) ? l : best);
}
export const tierPoints = item => item.tags.includes('clever') ? CLEVER_POINTS : TIER_POINTS[item.tier];

export const normalize = s => String(s).trim().toLowerCase()
  .replace(/^(git|the)\s+/, '')
  .replace(/^<\s*\/?|\s*\/?>$/g, '')
  .replace(/^\./, '')
  .replace(/\s+/g, ' ');

/** True when a and b differ by one insert, delete, swap or substitution. */
export function oneTypo(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    return a.slice(i + 1) === b.slice(i + 1) ||
      (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  }
  const [long, short] = a.length > b.length ? [a, b] : [b, a];
  return long.slice(i + 1) === short.slice(i);
}

/** Lowercase, no spaces, hyphens, underscores or dots (`+` and `#` stay). A trailing plural s is dropped on long keys. */
export function squash(s) {
  const k = normalize(s).replace(/[\s\-_.]+/g, '');
  return k.length >= 6 && k.endsWith('s') ? k.slice(0, -1) : k;
}

/** Edits to turn a into b: insert, delete, substitute, or swap two neighbours. */
export function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** Typos allowed by length: none up to 4 letters, one up to 7, two beyond. Digits must be exact. */
const allowed = g => /\d/.test(g) ? 0 : g.length <= 4 ? 0 : g.length <= 7 ? 1 : 2;

/**
 * Finds the list entry a guess refers to. Returns { entry } when it is safe to accept,
 * { suggestion } when one entry is just outside the typo limit, or {} otherwise.
 */
export function matchEntry(items, guess) {
  const g = squash(guess);
  if (!g) return {};
  const scored = items.map(item => {
    const keys = [item.name, ...item.aliases].map(squash);
    const exact = keys.includes(g);
    const near = keys.filter(k => k.length >= 5).map(k => editDistance(g, k));
    return { item, d: exact ? 0 : near.length ? Math.min(...near) : Infinity };
  });
  const exact = scored.find(s => s.d === 0);
  if (exact) return { entry: exact.item };
  const limit = allowed(g);
  const best = Math.min(...scored.map(s => s.d));
  const closest = scored.filter(s => s.d === best);
  if (closest.length !== 1) return {};
  if (limit && best <= limit) return { entry: closest[0].item };
  if (limit && g.length >= 6 && best === limit + 1) return { suggestion: closest[0].item };
  return {};
}

/** Finds the list entry a guess refers to, or null. */
export const findEntry = (items, guess) => matchEntry(items, guess).entry ?? null;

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

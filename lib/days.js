// Picks the seven prompts of a day and says whether a day follows the mix.
export const REPEAT_DAYS = 30;

const CASUAL_TOPICS = new Set(['app', 'gadget', 'videogame', 'console', 'social', 'retro', 'ai']);

/** The twist and audience of a prompt: its own if it has them, else worked out from its rule, kind, id and topic. Days saved before prompts carried them have neither. */
export function mixTags(prompt) {
  const spelt = Boolean(prompt.letter || prompt.rule);
  const twist = spelt ? 'spelling' : prompt.kind === 'package' ? 'package' : prompt.id.endsWith(':any') ? 'plain' : 'does';
  return { twist: prompt.twist ?? twist, casual: prompt.casual ?? (!spelt && CASUAL_TOPICS.has(prompt.template)) };
}

const isSpelling = p => p.twist === 'spelling';
const isPackage = p => p.twist === 'package';
const isMeaning = p => !isSpelling(p) && !isPackage(p);
const casualIn = day => day.filter(p => p.casual).length;

/** Seven topics, at most one spelling and one package prompt, at most `perTwist` of any twist, at least two casual. */
export function followsMix(day, perTwist = 2) {
  const tags = day.map(mixTags);
  const of = twist => tags.filter(t => t.twist === twist).length;
  return day.length === 7 && new Set(day.map(p => p.template)).size === 7
    && of('spelling') <= 1 && of('package') <= 1
    && tags.every(t => of(t.twist) <= perTwist) && casualIn(tags) >= 2;
}

function random(seed) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/**
 * Picks seven prompts from seven different topics, none used in `recent`, easiest first (a higher `count` is easier).
 * `keep` holds prompts already chosen for the day: they are all returned and count towards the mix.
 * The two-per-twist limit gives way first, then `avoid`, and only when that is needed to fill the day or give it two casual prompts.
 */
export function pickDay(date, pool, recent, avoid = new Set(), keep = []) {
  const next = random(date);
  const wantsSpelling = next() < 1 / 2, wantsPackage = next() < 1 / 3;
  const byId = new Map(pool.map(p => [p.id, p]));
  const kept = keep.map(p => ({ ...p, ...mixTags(byId.get(p.id) ?? p) }));
  const unused = pool.filter(p => !recent.has(p.id) && !kept.some(k => k.id === p.id));
  const preferred = unused.filter(p => !avoid.has(p.id));

  function fill(cap, candidates) {
    const day = [...kept];
    const take = fits => {
      if (day.length >= 7) return false;
      const open = candidates.filter(p => fits(p) && !day.some(d => d.template === p.template)
        && day.filter(d => d.twist === p.twist).length < cap);
      if (!open.length) return false;
      // Topics with more unused prompts are drawn more often, so none runs dry.
      const left = new Map();
      for (const p of open) left.set(p.template, (left.get(p.template) || 0) + 1);
      const [, template] = [...left].map(([t, n]) => [next() ** (1 / Math.min(n, 30)), t]).reduce((a, b) => (b[0] > a[0] ? b : a));
      const options = open.filter(p => p.template === template);
      day.push(options[Math.floor(next() * options.length)]);
      return true;
    };
    if (wantsSpelling && !day.some(isSpelling)) take(isSpelling);
    if (wantsPackage && !day.some(isPackage)) take(isPackage);
    while (casualIn(day) < 2 && take(p => isMeaning(p) && p.casual));
    while (take(isMeaning));
    return day;
  }

  const casualNeeded = Math.min(2, casualIn(kept) + 7 - kept.length);
  let short;
  let day;
  for (const [cap, candidates] of [...[2, 3, 4, 5, 7].map(cap => [cap, preferred]), [2, unused], [7, unused]]) {
    const filled = fill(cap, candidates);
    if (filled.length < 7) continue;
    if (casualIn(filled) >= casualNeeded) { day = filled; break; }
    short ??= filled;
  }
  day ??= short;
  if (!day) throw new Error(`cannot fill seven topics for ${date}`);
  return day.sort((a, b) => b.count - a.count);
}

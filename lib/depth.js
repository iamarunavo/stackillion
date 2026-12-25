// How many answers a prompt has across the rarity tiers, measured by the names at least two providers' models both give.
import { answerKey, normalize } from './match.js';
import { twistTest, PRODUCT_LINES } from './prompts.js';

const MIN_AGREED = 12;
const MIN_PER_BAND = 2;

// One model alone pads its list with variants and made-up names; only names both models give are counted.
const SYSTEM = `You help design a tech trivia game. You get a prompt. List up to 30 distinct real answers that strictly fit it, each with a rarity tier:
1 = almost everyone names it first; 2 = very well known; 3 = known to most people interested in the topic; 4 = known mainly to enthusiasts; 5 = known mostly to specialists or very niche.
Calibration from any topic: tier 1 Instagram, Google, Python, CPU; tier 2 Claude, Photoshop, Recursion; tier 3 Bluesky, Docker, Zune; tier 4 Dwarf Fortress, Nextdoor, Monad; tier 5 Are.na, Caves of Qud, PCIe riser.
Only real answers that exactly meet the prompt, including any starting letter or spelling condition. Never invent names, and do not list variants of one thing. If fewer than 30 exist, list fewer.
Reply with JSON only: {"answers": [{"name": "...", "tier": 1}]}`;

/** Names found in at least two of the lists, by `answerKey`, counted per band of their average tier. */
export function depthOf(lists) {
  const tiers = new Map();
  for (const list of lists) {
    const seen = new Set();
    for (const { name, tier } of list) {
      const key = answerKey(name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      tiers.set(key, [...(tiers.get(key) ?? []), tier]);
    }
  }
  const agreed = [...tiers.values()].filter(t => t.length >= 2).map(t => Math.round(t.reduce((s, v) => s + v, 0) / t.length));
  return {
    agreed: agreed.length,
    easy: agreed.filter(t => t <= 2).length,
    mid: agreed.filter(t => t === 3).length,
    rare: agreed.filter(t => t >= 4).length,
  };
}

export const deepEnough = d => d.agreed >= MIN_AGREED && d.easy >= MIN_PER_BAND && d.mid >= MIN_PER_BAND && d.rare >= MIN_PER_BAND;

function parseAnswers(text) {
  let reply;
  try { reply = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0]); } catch { return null; }
  if (!Array.isArray(reply?.answers)) return null;
  return reply.answers.filter(a => typeof a?.name === 'string' && a.name.trim() && a.name.length <= 80 && Number.isInteger(a.tier) && a.tier >= 1 && a.tier <= 5);
}

const fits = (prompt, name) => {
  const n = normalize(name);
  return (!prompt.letter || n.startsWith(prompt.letter)) && (!prompt.rule || twistTest(prompt.rule)(n));
};

export const RESCORE_AFTER_MS = 86_400_000;
export const BACKOFF_MS = 15 * 60_000;
export const SET_ASIDE_MS = 60 * 60_000;

/**
 * `vetNext()` scores one due open prompt, upcoming days first: one with no depth row, or a failing one tried once
 * and scored over RESCORE_AFTER_MS ago. The better of the two scores is kept, so one bad run cannot hide a prompt for good.
 * It answers 'vetted' after a score, 'off' without two providers, 'busy' once half of today's budget is spent or a
 * provider gave nothing, and 'done' when no prompt is due. Only calls that answered count against the budget. When a
 * provider gives nothing (a free tier's daily limit, say), vetting pauses for BACKOFF_MS and that prompt waits SET_ASIDE_MS.
 */
export function createVetter({ db, llm, budget, pool, now = Date.now }) {
  const open = pool.filter(p => p.kind === 'open');
  const stored = db.prepare('SELECT * FROM depth WHERE prompt_id = ?');
  const store = db.prepare('INSERT OR REPLACE INTO depth (prompt_id, agreed, easy, mid, rare, models, tries, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const upcomingDays = db.prepare('SELECT prompts FROM days WHERE date >= ? ORDER BY date');
  const setAside = new Map();
  let pausedUntil = 0;
  const due = row => !row || (!deepEnough(row) && row.tries < 2 && row.at <= now() - RESCORE_AFTER_MS);

  function nextPrompt() {
    const today = new Date(now()).toISOString().slice(0, 10);
    const upcoming = upcomingDays.all(today).flatMap(row => JSON.parse(row.prompts)).filter(p => p.kind === 'open');
    return [...upcoming, ...open].find(p => !(setAside.get(p.id) > now()) && due(stored.get(p.id)));
  }

  return {
    async vetNext() {
      if ((llm.providers ?? []).length < 2) return 'off';
      if (now() < pausedUntil || budget.used() >= budget.cap / 2) return 'busy';
      const prompt = nextPrompt();
      if (!prompt) return 'done';
      const system = prompt.lines ? `${SYSTEM}\n${PRODUCT_LINES}` : SYSTEM;
      const messages = [{ role: 'system', content: system }, { role: 'user', content: JSON.stringify({ prompt: prompt.text }) }];
      const answers = await llm.askEach(messages, parseAnswers);
      budget.spend(answers.length);
      if (answers.length < 2) {
        setAside.set(prompt.id, now() + SET_ASIDE_MS);
        pausedUntil = now() + BACKOFF_MS;
        return 'busy';
      }
      const fresh = {
        ...depthOf(answers.map(a => a.value.filter(x => fits(prompt, x.name)))),
        models: answers.map(a => `${a.provider}/${a.model}`).join(','),
        at: now(),
      };
      const old = stored.get(prompt.id);
      const kept = !old || deepEnough(fresh) || fresh.agreed > old.agreed ? fresh : old;
      store.run(prompt.id, kept.agreed, kept.easy, kept.mid, kept.rare, kept.models, (old?.tries ?? 0) + 1, kept.at);
      return 'vetted';
    },
  };
}

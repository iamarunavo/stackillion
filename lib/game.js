// Game rules on the server: days, sessions, timing, checking and scoring.
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { matchEntry, normalize, blend, packageBase, tierPoints, snapToTier, TIER_POINTS, CLEVER_POINTS } from './match.js';
import { packageChecker, ServiceDown } from './packages.js';
import { buildPool, pickDay, answersFor, twistTest, REPEAT_DAYS } from './prompts.js';
import { createJudge } from './judge.js';

export const SECONDS = 25;
const GRACE_MS = 1500;
const UNRATED_POINTS = 60; // a valid answer the judge could not rate starts at the middle level
const MIN_DOWNLOADS = 50; // stops empty name-squatted packages scoring 100

export const LAUNCH = '2026-12-24';

export function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS days (date TEXT PRIMARY KEY, prompts TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS answers (prompt_id TEXT, answer TEXT, count INTEGER NOT NULL, PRIMARY KEY (prompt_id, answer));
    CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, fetched_at INTEGER NOT NULL);
  `);
  return db;
}

const addDays = (date, n) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);

export function createGame({ db, fetcher, now = Date.now, judge = createJudge({ db, fetcher, now }) } = {}) {
  const pool = buildPool();
  const lookup = packageChecker(db, fetcher);
  const sessions = new Map();

  const readDay = db.prepare('SELECT prompts FROM days WHERE date = ?');
  const writeDay = db.prepare('INSERT OR IGNORE INTO days (date, prompts) VALUES (?, ?)');
  const counts = db.prepare('SELECT answer, count FROM answers WHERE prompt_id = ?');
  const bump = db.prepare(`INSERT INTO answers (prompt_id, answer, count) VALUES (?, ?, 1)
    ON CONFLICT (prompt_id, answer) DO UPDATE SET count = count + 1`);

  /** Generates every missing day up to `until`, in order, so history stays fixed. */
  function ensureDays(until) {
    const recent = [];
    for (let date = LAUNCH; date <= until; date = addDays(date, 1)) {
      let row = readDay.get(date);
      if (!row) {
        const used = new Set(recent.slice(-(REPEAT_DAYS - 1)).flat());
        writeDay.run(date, JSON.stringify(pickDay(date, pool, used)));
        row = readDay.get(date);
      }
      recent.push(JSON.parse(row.prompts).map(p => p.id));
    }
  }

  function dayPrompts(date) {
    ensureDays(addDays(date, 14)); // two weeks ahead, so sets can be reviewed
    return JSON.parse(readDay.get(date).prompts);
  }

  const publicPrompt = s => ({ index: s.index, total: s.prompts.length, text: s.prompts[s.index].text, seconds: SECONDS });

  function start() {
    for (const [id, s] of sessions) if (now() - s.created > 3_600_000) sessions.delete(id);
    if (sessions.size >= 10_000) throw new Error('server is busy');
    const today = new Date(now()).toISOString().slice(0, 10);
    const date = today < LAUNCH ? LAUNCH : today;
    const id = randomUUID();
    sessions.set(id, { created: now(), date, prompts: dayPrompts(date), index: 0, deadline: null, busy: false, judgeCalls: { n: 0 } });
    return { id, date, number: (Date.parse(date) - Date.parse(LAUNCH)) / 86_400_000 + 1 };
  }

  const session = id => sessions.get(id);

  /** Reveals the current prompt and starts its clock. Calling twice does not reset it. */
  function next(id) {
    const s = session(id);
    if (!s) return { error: 'unknown session' };
    if (s.index >= s.prompts.length) return { done: true };
    s.deadline ??= now() + SECONDS * 1000;
    return { ...publicPrompt(s), remaining: Math.max(0, s.deadline - now()) / 1000 };
  }

  function advance(s) {
    s.index++;
    s.deadline = null;
  }

  function rarer(prompt, rows, name, points) {
    if (prompt.kind !== 'list') return null;
    const given = new Map(rows.map(r => [r.answer, r.count]));
    const top = Math.max(0, ...given.values());
    const better = answersFor(prompt).filter(i =>
      i.name !== name && snapToTier(blend(tierPoints(i), given.get(i.name), top, rows.length), i.tags.includes('clever')) > points);
    return better.length ? better[Math.floor(Math.random() * better.length)].name : null;
  }

  /** Starting score for an answer the judge accepted: its own rarity rating, a joke answer, or the middle level. */
  const ratedPoints = v => v.joke ? CLEVER_POINTS : v.tier ? TIER_POINTS[v.tier - 1] : UNRATED_POINTS;

  /** The prompt's letter and spelling rules, checked in code because a model is unreliable at them. */
  function breaksRules(prompt, name) {
    const n = normalize(name);
    if (prompt.letter && !n.startsWith(prompt.letter)) return `It has to start with ${prompt.letter.toUpperCase()}.`;
    if (prompt.rule && !twistTest(prompt.rule)(n)) return 'That does not fit the twist in the prompt.';
    return null;
  }

  async function check(prompt, guess, s) {
    if (prompt.kind === 'list' || prompt.kind === 'open') {
      const { entry, suggestion } = prompt.kind === 'list' ? matchEntry(answersFor(prompt), guess) : {};
      if (entry) return { name: entry.name, base: tierPoints(entry), clever: entry.tags.includes('clever') };
      const notListed = { reason: prompt.kind === 'list' ? 'Not on the list for this prompt.' : "That doesn't look like a match for this prompt.", suggestion: suggestion?.name };
      if (suggestion) return notListed;
      const broken = breaksRules(prompt, guess);
      if (broken) return { reason: broken };
      const verdict = await judge(prompt, guess, s.judgeCalls);
      if (verdict.unavailable) return { reason: "Couldn't check that one right now. Try again in a moment." };
      if (!verdict.valid) return notListed;
      const brokenName = breaksRules(prompt, verdict.name);
      return brokenName ? { reason: brokenName } : { name: verdict.name, base: ratedPoints(verdict), clever: verdict.joke === true };
    }
    const name = normalize(guess);
    if (prompt.letter && !name.startsWith(prompt.letter)) return { reason: `It has to start with ${prompt.letter.toUpperCase()}.` };
    let pkg;
    try {
      pkg = await lookup(prompt.registry, name);
    } catch (error) {
      if (error instanceof ServiceDown) return { reason: 'The package registry is not answering. Try again.' };
      throw error;
    }
    if (!pkg) return { reason: 'No package with that name.' };
    if (prompt.words && !prompt.words.some(w => pkg.text.includes(w))) return { reason: 'It exists, but it does not look like it is for this.' };
    if (pkg.downloads != null && pkg.downloads < MIN_DOWNLOADS) return { reason: 'It exists, but almost nobody uses it.' };
    return { name: pkg.name, base: packageBase(pkg.downloads), downloads: pkg.downloads };
  }

  async function answer(id, guess) {
    const s = session(id);
    if (!s) return { error: 'unknown session' };
    if (s.index >= s.prompts.length || s.deadline == null) return { error: 'no prompt is open' };
    if (s.busy) return { error: 'still checking your last answer' };
    if (now() > s.deadline + GRACE_MS) return { ...skip(id), reason: 'Out of time.' };
    const index = s.index;
    s.busy = true;
    try {
      const prompt = s.prompts[index];
      const result = await check(prompt, String(guess ?? '').slice(0, 120), s);
      if (s.index !== index) return { error: 'that prompt has closed' };
      if (!result.name) return { correct: false, reason: result.reason, suggestion: result.suggestion };
      const rows = counts.all(prompt.id);
      const total = rows.reduce((sum, r) => sum + r.count, 0);
      const top = Math.max(0, ...rows.map(r => r.count));
      const mine = rows.find(r => r.answer === result.name)?.count ?? 0;
      const points = snapToTier(blend(result.base, mine, top, total), result.clever);
      const share = total ? Math.round((mine / total) * 100) : null;
      const suggestion = rarer(prompt, rows, result.name, points);
      bump.run(prompt.id, result.name);
      advance(s);
      return { correct: true, name: result.name, points, share, players: total, rarer: suggestion, downloads: result.downloads ?? null, done: s.index >= s.prompts.length };
    } finally {
      s.busy = false;
    }
  }

  function skip(id) {
    const s = session(id);
    if (!s) return { error: 'unknown session' };
    if (s.index >= s.prompts.length) return { done: true };
    advance(s);
    return { correct: false, skipped: true, done: s.index >= s.prompts.length };
  }

  return { start, next, answer, skip, dayPrompts, pool };
}

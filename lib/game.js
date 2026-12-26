// Game rules on the server: days, sessions, timing, checking and scoring.
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { normalize, answerKey, packageBase, snapToTier, TIER_POINTS, CLEVER_POINTS } from './match.js';
import { packageChecker, ServiceDown } from './packages.js';
import { buildPool, pickDay, followsMix, twistTest, REPEAT_DAYS } from './prompts.js';
import { createJudge } from './judge.js';
import { createFamiliarity } from './familiarity.js';
import { deepEnough } from './depth.js';
import { dayAt } from '../public/day.js';

export const SECONDS = 25;
const GRACE_MS = 1500;
const SESSION_MS = 25 * 3_600_000; // a player can come back until the day ends, and the day the clocks go back has 25 hours
const POINTS_KEPT_MS = 7 * 86_400_000;
const IN_MEMORY_MS = 3_600_000; // after this a round is read from the database again
const UNRATED_POINTS = 60; // a valid answer the judge could not rate scores the middle level
const MIN_DOWNLOADS = 50; // stops empty name-squatted packages scoring 100
const MAX_CROWD = 10;
const MAX_KNOWN = 40;
const MAX_RATED = 12;

export const LAUNCH = '2026-12-24';

export function openDb(path) {
  // Writes wait up to 5 s for a lock, like the one a snapshot holds, instead of failing at once.
  const db = new DatabaseSync(path, { timeout: 5000 });
  // Depth scores from before models were recorded can't be traced to the model that wrote them; the vetter rebuilds them.
  const depthColumns = db.prepare("SELECT name FROM pragma_table_info('depth')").all().map(c => c.name);
  if (depthColumns.length && !depthColumns.includes('models')) db.exec('DROP TABLE depth');
  else if (depthColumns.length && !depthColumns.includes('keyed')) db.exec('ALTER TABLE depth ADD COLUMN keyed INTEGER NOT NULL DEFAULT 0');
  db.exec(`
    CREATE TABLE IF NOT EXISTS days (date TEXT PRIMARY KEY, prompts TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS answers (prompt_id TEXT, answer TEXT, count INTEGER NOT NULL, PRIMARY KEY (prompt_id, answer));
    CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, fetched_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS plays (date TEXT, player TEXT, session TEXT, PRIMARY KEY (date, player));
    CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, data TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS depth (prompt_id TEXT PRIMARY KEY, agreed INTEGER NOT NULL, easy INTEGER NOT NULL, mid INTEGER NOT NULL, rare INTEGER NOT NULL, models TEXT NOT NULL, tries INTEGER NOT NULL, at INTEGER NOT NULL, keyed INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS answer_key (prompt_id TEXT, key TEXT, name TEXT NOT NULL, tier INTEGER NOT NULL, models INTEGER NOT NULL, spread INTEGER, PRIMARY KEY (prompt_id, key));
    CREATE TABLE IF NOT EXISTS judged_tiers (topic TEXT, key TEXT, name TEXT NOT NULL, tier INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (topic, key));
    CREATE INDEX IF NOT EXISTS answer_key_by_key ON answer_key (key);
    CREATE TABLE IF NOT EXISTS answer_points (date TEXT, prompt_id TEXT, key TEXT, points INTEGER NOT NULL, PRIMARY KEY (date, prompt_id, key));
    CREATE TABLE IF NOT EXISTS prompt_stats (prompt_id TEXT PRIMARY KEY, accepted INTEGER NOT NULL DEFAULT 0, rejected INTEGER NOT NULL DEFAULT 0, skipped INTEGER NOT NULL DEFAULT 0);
  `);
  const playColumns = db.prepare("SELECT name FROM pragma_table_info('plays')").all().map(c => c.name);
  if (!playColumns.includes('session')) db.exec('ALTER TABLE plays ADD COLUMN session TEXT');
  const keyColumns = db.prepare("SELECT name FROM pragma_table_info('answer_key')").all().map(c => c.name);
  if (!keyColumns.includes('spread')) db.exec('ALTER TABLE answer_key ADD COLUMN spread INTEGER');
  db.exec(`DELETE FROM days WHERE prompts LIKE '%"kind":"list"%'`);
  return db;
}

/** Prompt ids the owner never wants in a day, from data/banned-prompts.json. */
function readBanned() {
  try { return JSON.parse(readFileSync(new URL('../data/banned-prompts.json', import.meta.url), 'utf8')); } catch { return []; }
}

const addDays = (date, n) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);

export function createGame({ db, fetcher, now = Date.now, judge = createJudge({ db, fetcher, now }), banned = readBanned() } = {}) {
  const pool = buildPool();
  const lookup = packageChecker(db, fetcher);
  const familiarity = createFamiliarity({ db, now });
  const sessions = new Map();
  const readSession = db.prepare('SELECT data, created FROM sessions WHERE id = ?');
  const writeSession = db.prepare('INSERT OR REPLACE INTO sessions (id, data, created) VALUES (?, ?, ?)');
  const dropOldSessions = db.prepare('DELETE FROM sessions WHERE created < ?');
  const readPlay = db.prepare('SELECT session FROM plays WHERE date = ? AND player = ?');
  const writePlay = db.prepare('INSERT OR REPLACE INTO plays (date, player, session) VALUES (?, ?, ?)');
  const readPoints = db.prepare('SELECT points FROM answer_points WHERE date = ? AND prompt_id = ? AND key = ?');
  const writePoints = db.prepare('INSERT OR IGNORE INTO answer_points (date, prompt_id, key, points) VALUES (?, ?, ?, ?)');
  const dropOldPoints = db.prepare('DELETE FROM answer_points WHERE date < ?');
  const depthRows = db.prepare('SELECT * FROM depth');
  const keyNames = db.prepare('SELECT name, tier, models FROM answer_key WHERE prompt_id = ? ORDER BY models DESC, name');
  const stat = db.prepare(`INSERT INTO prompt_stats (prompt_id, accepted, rejected, skipped) VALUES (?, ?, ?, ?)
    ON CONFLICT (prompt_id) DO UPDATE SET accepted = accepted + excluded.accepted, rejected = rejected + excluded.rejected, skipped = skipped + excluded.skipped`);

  const readDay = db.prepare('SELECT prompts FROM days WHERE date = ?');
  const writeDay = db.prepare('INSERT OR IGNORE INTO days (date, prompts) VALUES (?, ?)');
  const counts = db.prepare('SELECT answer, count FROM answers WHERE prompt_id = ?');
  const bump = db.prepare(`INSERT INTO answers (prompt_id, answer, count) VALUES (?, ?, 1)
    ON CONFLICT (prompt_id, answer) DO UPDATE SET count = count + 1`);

  const laterDays = db.prepare('SELECT date, prompts FROM days WHERE date > ? ORDER BY date');
  const daysAround = db.prepare('SELECT prompts FROM days WHERE date BETWEEN ? AND ? AND date != ?');
  const updateDay = db.prepare('UPDATE days SET prompts = ? WHERE date = ?');

  /** Ids of banned prompts and of those that failed the depth check. */
  const avoidedPrompts = () => new Set([...banned, ...depthRows.all().filter(d => !deepEnough(d)).map(d => d.prompt_id)]);

  /** The date players get now. */
  function gameDate() {
    const today = dayAt(now());
    return today < LAUNCH ? LAUNCH : today;
  }

  /** Generates the missing days from a repeat gap before `from` up to `until`, in order, so history stays fixed. */
  function ensureDays(from, until) {
    const recent = [];
    const avoid = avoidedPrompts();
    const start = addDays(from, -REPEAT_DAYS);
    for (let date = start < LAUNCH ? LAUNCH : start; date <= until; date = addDays(date, 1)) {
      let row = readDay.get(date);
      if (!row) {
        const used = new Set(recent.slice(-(REPEAT_DAYS - 1)).flat());
        writeDay.run(date, JSON.stringify(pickDay(date, pool, used, avoid)));
        row = readDay.get(date);
      }
      recent.push(JSON.parse(row.prompts).map(p => p.id));
    }
  }

  function dayPrompts(date) {
    ensureDays(date, addDays(date, 14)); // two weeks ahead, so sets can be reviewed
    return JSON.parse(readDay.get(date).prompts);
  }

  /** A prompt to take `weak`'s place in `day`, none of them from `used`, or undefined. */
  function replacement(date, day, weak, used) {
    const kept = day.filter(p => p !== weak);
    const followed = followsMix(day);
    const keepsMix = p => followsMix([...kept, p]);
    // A banned or thin prompt is worse for players than a third prompt of one twist.
    const goodEnough = p => !followed || followsMix([...kept, p], Infinity);
    for (const allowed of [keepsMix, goodEnough]) {
      const barred = new Set([...used, ...pool.filter(p => !allowed(p)).map(p => p.id)]);
      try {
        return pickDay(date, pool, barred, new Set(), kept).find(p => !kept.some(k => k.id === p.id));
      } catch {
        // pickDay throws when no prompt can fill the gap.
      }
    }
  }

  /** Swaps banned and failing prompts out of the stored days after today, one for one. Returns how many it swapped. */
  function repairDays() {
    const avoid = avoidedPrompts();
    let swapped = 0;
    for (const { date, prompts } of laterDays.all(gameDate())) {
      let day = JSON.parse(prompts);
      const weak = day.filter(p => avoid.has(p.id));
      if (!weak.length) continue;
      const nearby = daysAround.all(addDays(date, 1 - REPEAT_DAYS), addDays(date, REPEAT_DAYS - 1), date)
        .flatMap(row => JSON.parse(row.prompts).map(p => p.id));
      const used = new Set([...nearby, ...avoid]);
      let changed = 0;
      for (const prompt of weak) {
        const added = replacement(date, day, prompt, used);
        if (!added) continue;
        day = [...day.filter(p => p !== prompt), added].sort((a, b) => b.count - a.count);
        changed++;
      }
      if (changed) updateDay.run(JSON.stringify(day), date);
      swapped += changed;
    }
    return swapped;
  }

  const publicPrompt = s => ({ index: s.index, total: s.prompts.length, text: s.prompts[s.index].text, seconds: SECONDS });

  /** Stores a session so a restart can pick it up. `busy` is not stored: an answer in flight dies with the process. */
  function save(s) {
    const { id, created, busy, ...data } = s;
    writeSession.run(id, JSON.stringify(data), created);
  }

  /**
   * The player's round for today: a new one, or the one they already started. `results` holds its closed prompts, with a null name for a miss.
   * Without a player id every call starts a new round.
   */
  function start(player) {
    for (const [id, s] of sessions) if (!s.busy && now() - s.created > IN_MEMORY_MS) sessions.delete(id);
    dropOldSessions.run(now() - SESSION_MS);
    dropOldPoints.run(new Date(now() - POINTS_KEPT_MS).toISOString().slice(0, 10));
    if (sessions.size >= 10_000) throw new Error('server is busy');
    const date = gameDate();
    const play = player && readPlay.get(date, player);
    let s = play?.session ? session(play.session) : undefined;
    if (!s) {
      // A play with no round was recorded before rounds were linked to players, and it is already in the counts.
      s = { id: randomUUID(), created: now(), date, prompts: dayPrompts(date), index: 0, deadline: null, busy: false, judgeCalls: { n: 0 }, counts: !play, results: [] };
      sessions.set(s.id, s);
      save(s);
      if (player) writePlay.run(date, player, s.id);
    }
    return { id: s.id, date, results: s.results, number: (Date.parse(date) - Date.parse(LAUNCH)) / 86_400_000 + 1 };
  }

  function session(id) {
    let s = sessions.get(id);
    if (!s && typeof id === 'string') {
      const row = readSession.get(id);
      if (row) sessions.set(id, s = { ...JSON.parse(row.data), id, created: row.created, busy: false });
    }
    if (s && now() - s.created > SESSION_MS) {
      sessions.delete(id);
      return undefined;
    }
    return s;
  }

  /** Reveals the current prompt and starts its clock. Calling twice does not reset it. */
  function next(id) {
    const s = session(id);
    if (!s) return { error: 'unknown session' };
    if (s.index >= s.prompts.length) return { done: true };
    if (s.deadline == null) {
      s.deadline = now() + SECONDS * 1000;
      save(s);
    }
    return { ...publicPrompt(s), remaining: Math.max(0, s.deadline - now()) / 1000 };
  }

  function advance(s, name, points) {
    s.results?.push({ name, points });
    s.index++;
    s.deadline = null;
  }

  /** What players answered, with spellings of one answer merged. Each entry shows its most common spelling. */
  function crowd(promptId) {
    const merged = new Map();
    for (const row of counts.all(promptId)) {
      const key = answerKey(row.answer);
      const entry = merged.get(key) ?? { key, answer: row.answer, count: 0, best: 0 };
      entry.count += row.count;
      if (row.count > entry.best) { entry.best = row.count; entry.answer = row.answer; }
      merged.set(key, entry);
    }
    return [...merged.values()];
  }

  /** Another answer players gave as often as this one or less often, or null. Only open prompts have one. */
  function rarer(prompt, rows, name, mine) {
    if (prompt.kind !== 'open') return null;
    const lessCommon = rows.filter(r => r.key !== answerKey(name) && r.count <= mine);
    return lessCommon.length ? lessCommon[Math.floor(Math.random() * lessCommon.length)].answer : null;
  }

  /** Score for an answer the judge accepted: its own rarity rating, a joke answer, or the middle level. */
  const ratedPoints = v => v.joke ? CLEVER_POINTS : v.tier ? TIER_POINTS[v.tier - 1] : UNRATED_POINTS;

  /** The prompt's letter and spelling rules, checked in code because a model is unreliable at them. */
  function breaksRules(prompt, name) {
    const n = normalize(name);
    return Boolean(prompt.letter && !n.startsWith(prompt.letter)) || Boolean(prompt.rule && !twistTest(prompt.rule)(n));
  }

  /**
   * Key answers to rate a guess against, one tier after another so they span the tiers.
   * A name only one model gave can be invented, so it stands in only for a tier with no other.
   */
  function ratedNames(key, topic) {
    const retiered = key.map(r => ({ ...r, tier: familiarity.agreedTier(topic, answerKey(r.name)) ?? r.tier }));
    const tiers = Map.groupBy(retiered, r => r.tier);
    const queues = [...tiers.keys()].sort().map(tier => {
      const rows = tiers.get(tier);
      const agreed = rows.filter(r => r.models === 2);
      return agreed.length ? agreed : rows.slice(0, 1);
    });
    const spread = [];
    for (let i = 0; queues.some(q => i < q.length); i++) {
      for (const q of queues) if (i < q.length) spread.push({ name: q[i].name, tier: q[i].tier });
    }
    return spread.slice(0, MAX_RATED);
  }

  /** Crowd names, most common first, then the key names found in neither them nor `rated`. */
  function knownNames(promptId, key, rated) {
    const common = crowd(promptId).sort((a, b) => b.count - a.count).slice(0, MAX_CROWD);
    const names = new Map(common.map(r => [r.key, r.answer]));
    const listed = new Set(rated.map(r => answerKey(r.name)));
    for (const { name } of key) {
      if (!listed.has(answerKey(name)) && !names.has(answerKey(name))) names.set(answerKey(name), name);
    }
    return [...names.values()].slice(0, MAX_KNOWN);
  }

  async function check(prompt, guess, s) {
    if (prompt.kind !== 'package') {
      const rejected = suggestion => ({ reason: 'Not accepted.', suggestion });
      if (breaksRules(prompt, guess)) return rejected();
      const key = keyNames.all(prompt.id);
      const rated = ratedNames(key, prompt.template);
      const verdict = await judge(prompt, guess, s.judgeCalls, knownNames(prompt.id, key, rated), rated);
      if (verdict.unavailable) return { reason: verdict.capped ? "Today's checks are used up. Come back tomorrow." : "Couldn't check that one right now. Try again in a moment." };
      if (!verdict.valid) return rejected(verdict.suggestion && !breaksRules(prompt, verdict.suggestion) ? verdict.suggestion : undefined);
      if (breaksRules(prompt, verdict.name)) return rejected();
      // A joke scores as one whatever its tier, so it must not set the topic's tier for this answer.
      const tier = verdict.listed || verdict.joke ? verdict.tier : familiarity.tierFor(prompt, [verdict.name, guess], verdict.tier);
      return { name: verdict.name, base: ratedPoints({ ...verdict, tier }), clever: verdict.joke === true };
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

  /** The points of an answer on `date`: the first rating of it that day stands for every player. */
  function fixedPoints(date, prompt, { name, base, clever, downloads }) {
    const isPackage = prompt.kind === 'package';
    // "request" and "requests" are two packages, but would share an answer key.
    const row = [date, prompt.id, isPackage ? name : answerKey(name)];
    const points = snapToTier(base, clever);
    const isGuess = isPackage && downloads == null; // the download service was down, so a later answer may do better
    if (!isGuess) writePoints.run(...row, points);
    return readPoints.get(...row)?.points ?? points;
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
      if (!result.name) {
        if (s.counts && result.reason === 'Not accepted.') stat.run(prompt.id, 0, 1, 0);
        return { correct: false, reason: result.reason, suggestion: result.suggestion };
      }
      const rows = crowd(prompt.id);
      const total = rows.reduce((sum, r) => sum + r.count, 0);
      const mine = rows.find(r => r.key === answerKey(result.name))?.count ?? 0;
      const points = fixedPoints(s.date, prompt, result);
      const share = total ? Math.round((mine / total) * 100) : null;
      const suggestion = rarer(prompt, rows, result.name, mine);
      if (s.counts) {
        bump.run(prompt.id, result.name);
        stat.run(prompt.id, 1, 0, 0);
      }
      advance(s, result.name, points);
      return { correct: true, name: result.name, points, share, same: mine, players: total, rarer: suggestion, downloads: result.downloads ?? null, done: s.index >= s.prompts.length };
    } finally {
      s.busy = false;
      save(s);
    }
  }

  function skip(id) {
    const s = session(id);
    if (!s) return { error: 'unknown session' };
    if (s.index >= s.prompts.length) return { done: true };
    // With no prompt open, the page is closing one whose answer was accepted but whose reply never reached it.
    if (s.deadline != null) {
      if (s.counts) stat.run(s.prompts[s.index].id, 0, 0, 1);
      advance(s, null, 0);
      save(s);
    }
    return { correct: false, skipped: true, done: s.index >= s.prompts.length };
  }

  return { start, next, answer, skip, dayPrompts, repairDays, pool };
}

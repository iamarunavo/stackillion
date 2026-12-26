import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { packageBase, snapToTier, answerKey, keyedTier, TIER_POINTS } from '../lib/match.js';
import { createGame, openDb, SECONDS } from '../lib/game.js';
import { buildPool, pickDay, followsMix, REPEAT_DAYS } from '../lib/prompts.js';
import { createApp, vetAndRepair } from '../server.js';
import { solve as solveOpen } from '../e2e/support.mjs';

const reply = (status, body) => ({ status, ok: status < 400, json: async () => body });

// A stand-in for npm and PyPI, so tests do not need the network.
const registry = downloads => async url => {
  if (url.includes('api.npmjs.org')) return reply(200, { downloads });
  if (url.includes('pypistats.org')) return reply(200, { data: { last_week: downloads } });
  if (url.includes('nothing-here')) return reply(404);
  const name = url.includes('pypi.org') ? url.split('/').at(-2) : url.split('/').at(-2);
  const info = { name, description: 'a test cli for http requests, dates, data, web, machine learning, validation', version: '1.0.0' };
  return reply(200, url.includes('pypi.org') ? { info } : info);
};

function setup(options = {}) {
  let time = Date.parse('2027-03-01T12:00:00Z');
  const db = openDb(':memory:');
  const judge = options.judge ?? (async (_p, guess) => guess.includes('xqk') ? { valid: true, name: guess, tier: 3 } : { unavailable: true });
  const game = createGame({ db, fetcher: options.fetcher ?? registry(options.downloads ?? 500), now: () => time, judge, banned: options.banned });
  return { game, db, tick: ms => { time += ms; } };
}

/** A valid answer for whatever prompt is open. */
const solve = prompt => prompt.kind === 'open' ? solveOpen(prompt) : `${prompt.letter ?? 'p'}-sample`;

test('package scores run from 10 to 100', () => {
  assert.equal(packageBase(500_000_000), 10);
  assert.equal(packageBase(60), 100);
  assert.equal(packageBase(null), 40);
});

test('scores snap to Krillion-style levels', () => {
  assert.deepEqual([1, 12, 21, 44, 46, 72, 73, 93, 99].map(p => snapToTier(p)), [10, 10, 30, 30, 60, 60, 85, 100, 100]);
  assert.equal(snapToTier(66), 60);
  assert.equal(snapToTier(66, true), 60);
  assert.equal(snapToTier(14, true), 15, 'a "too clever" answer can sit on the 15 level');
  assert.equal(snapToTier(18), 10, 'other answers never land on 15');
  assert.equal(snapToTier(0), 10);
  for (let p = 0; p <= 100; p++) assert.ok([10, 30, 60, 85, 100].includes(snapToTier(p)), String(p));
});

test('the judge rating sets the points of an answer', async () => {
  const points = async verdict => {
    const { game, id } = await atOpenPrompt(plain, { judge: fakeJudge(verdict) });
    return (await game.answer(id, 'zz unlisted thing')).points;
  };
  assert.equal(await points({ valid: true, name: 'A', tier: 1 }), 10);
  assert.equal(await points({ valid: true, name: 'B', tier: 3 }), 60);
  assert.equal(await points({ valid: true, name: 'C', tier: 5 }), 100);
  assert.equal(await points({ valid: true, name: 'D' }), 60, 'unrated answers get the middle level');
  assert.equal(await points({ valid: true, name: 'E', tier: 5, joke: true }), 15, 'a joke answer is "too clever" whatever its tier');
});

test('the answer key sets the tier, and the judge only fills the gaps', () => {
  assert.equal(keyedTier({ tier: 2, models: 2 }, 4, 20), 2, 'both models named it: the key wins');
  assert.equal(keyedTier({ tier: 2, models: 1 }, 4, 20), 3, 'one model named it: average with the judge');
  assert.equal(keyedTier(null, 1, 20), 3, 'off a full key: not common');
  assert.equal(keyedTier(null, 1, 12), 3, 'a key with 12 agreed names is full');
  assert.equal(keyedTier(null, 1, 11), 1, 'off a thin key: the judge stands');
  assert.equal(keyedTier(null, 5, 20), 5);
  assert.equal(keyedTier(null, undefined, 20), undefined, 'unrated stays unrated');
});

/** Answers `guess` on a prompt whose key holds `agreed` names both models gave, the first of them Grok at tier 2. */
async function keyedAnswer(verdict, guess, agreed = 20) {
  const { game, db, id, prompt } = await atOpenPrompt(plain, { judge: fakeJudge(verdict) });
  const seed = db.prepare('INSERT INTO answer_key (prompt_id, key, name, tier, models) VALUES (?, ?, ?, ?, 2)');
  const names = ['Grok', ...Array.from({ length: agreed - 1 }, (_, i) => `Name ${i}`)];
  names.forEach((name, i) => seed.run(prompt.id, answerKey(name), name, i ? 3 : 2));
  return game.answer(id, guess);
}

test('a keyed answer scores the tier from the key, however it is written', async () => {
  assert.equal((await keyedAnswer({ valid: true, name: 'Grok', tier: 4 }, 'Grok')).points, 30);
  assert.equal((await keyedAnswer({ valid: true, name: 'GROK', tier: 4 }, 'grok')).points, 30);
  assert.equal((await keyedAnswer({ valid: true, name: 'xAI chatbot', tier: 4 }, 'g rok')).points, 30, 'found by the guess');
});

test('a joke answer that is in the key is still "too clever"', async () => {
  assert.equal((await keyedAnswer({ valid: true, name: 'Grok', tier: 4, joke: true }, 'grok')).points, 15);
});

test('an answer off the key is at least mid-rare only when enough names are agreed', async () => {
  const verdict = { valid: true, name: 'Zork', tier: 1 };
  assert.equal((await keyedAnswer(verdict, 'zork', 12)).points, 60);
  assert.equal((await keyedAnswer(verdict, 'zork', 11)).points, 10);
  assert.equal((await keyedAnswer({ valid: true, name: 'Zork' }, 'zork')).points, 60, 'unrated');
});

test('names only one model gave do not count towards the floor', async () => {
  const { game, db, id, prompt } = await atOpenPrompt(plain, { judge: fakeJudge({ valid: true, name: 'Zork', tier: 1 }) });
  const seed = db.prepare('INSERT INTO answer_key (prompt_id, key, name, tier, models) VALUES (?, ?, ?, 3, ?)');
  for (let i = 0; i < 15; i++) seed.run(prompt.id, answerKey(`Name ${i}`), `Name ${i}`, i < 11 ? 2 : 1);
  assert.equal((await game.answer(id, 'zork')).points, 10);
});

test('an answer keeps its tier on another prompt of the topic', async () => {
  const { game, db, id, prompt } = await atOpenPrompt(plain, { judge: fakeJudge({ valid: true, name: 'Zork', tier: 5 }) });
  seedKey(db, `${prompt.template}:other`, [{ name: 'Zork', tier: 2 }]);
  assert.equal((await game.answer(id, 'zork')).points, 30);
});

test('a joke answer leaves no remembered tier', async () => {
  const { game, db, id } = await atOpenPrompt(plain, { judge: fakeJudge({ valid: true, name: 'Zork', tier: 4, joke: true }) });
  assert.equal((await game.answer(id, 'zork')).points, 15);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM judged_tiers').get().n, 0);
});

test('the judge is shown topic tiers', async () => {
  let rated;
  const judge = async (_prompt, _guess, _calls, _known, r) => { rated = r; return { valid: true, name: 'Zork', tier: 3 }; };
  const { game, db, id, prompt } = await atOpenPrompt(p => plain(p) && p.id !== `${p.template}:any`, { judge });
  seedKey(db, prompt.id, [{ name: 'Grok', tier: 2 }]);
  seedKey(db, `${prompt.template}:any`, [{ name: 'Grok', tier: 4 }]);
  await game.answer(id, 'zork');
  assert.deepEqual(rated, [{ name: 'Grok', tier: 4 }]);
});

/** A fake judge that returns `verdict` and counts how often it is asked. */
const fakeJudge = verdict => { const f = async () => { f.calls++; return verdict; }; f.calls = 0; return f; };

/** Opens days (up to 60) until a judged prompt that fits `pred` is open. */
async function atOpenPrompt(pred, options) {
  for (let day = 0; day < 60; day++) {
    const s = setup(options);
    s.tick(day * 86_400_000);
    const { id, date } = s.game.start();
    for (const prompt of s.game.dayPrompts(date)) {
      s.game.next(id);
      if (prompt.kind === 'open' && pred(prompt)) return { ...s, id, prompt };
      s.game.skip(id);
    }
  }
  assert.fail('no day has a prompt like that');
}
const plain = p => !p.letter && !p.rule;
const answerCount = db => db.prepare('SELECT COUNT(*) AS n FROM answers').get().n;

test('every answer goes to the judge, so no name gets a free pass', async () => {
  const judge = fakeJudge({ valid: false });
  const { game, db, id } = await atOpenPrompt(plain, { judge });
  const r = await game.answer(id, 'Python');
  assert.equal(r.correct, false);
  assert.equal(judge.calls, 1);
  assert.equal(answerCount(db), 0);
});

test('a rejected answer just says it was not accepted', async () => {
  const judge = fakeJudge({ valid: false });
  const open = await atOpenPrompt(plain, { judge });
  assert.equal((await open.game.answer(open.id, 'Python')).reason, 'Not accepted.');
  const letter = await atOpenPrompt(p => p.letter, { judge });
  const wrongStart = letter.prompt.letter === 'z' ? 'a thing' : 'zz thing';
  assert.equal((await letter.game.answer(letter.id, wrongStart)).reason, 'Not accepted.');
});

test('a judged answer is scored by its rating and counted', async () => {
  const judge = fakeJudge({ valid: true, name: 'Zork', tier: 4 });
  const { game, db, id } = await atOpenPrompt(plain, { judge });
  const r = await game.answer(id, 'zork');
  assert.ok(r.correct);
  assert.equal(r.name, 'Zork');
  assert.equal(r.points, 85);
  assert.equal(judge.calls, 1);
  assert.equal(db.prepare('SELECT count FROM answers WHERE answer = ?').get('Zork').count, 1);
});

test('the pool is topics and twists, with no answer lists', () => {
  const pool = buildPool();
  const judged = pool.filter(p => p.kind !== 'package');
  assert.ok(judged.every(p => p.kind === 'open' && !p.list && p.text.startsWith('Name ') && p.count > 0 && Array.isArray(p.category)));
  assert.ok(new Set(judged.map(p => p.template)).size >= 20, 'at least twenty topics');
  const http = judged.filter(p => p.template === 'http');
  assert.ok(http.length >= 10 && http.every(p => !p.letter && (!p.rule || /^(has|ends):\d$/.test(p.rule))), 'status codes only get digit twists');
  assert.ok(judged.filter(p => p.template !== 'http').every(p => !/^(short|ends):/.test(p.rule ?? '')), 'no twists that open names rarely meet');
});

test('topics get twists by how broad they are', () => {
  // Hand-written rows have no category; they must not count towards a built-in topic's twists.
  const pool = buildPool().filter(p => p.kind === 'open' && p.category.length);
  const of = template => pool.filter(p => p.template === template);
  const qualifiers = template => of(template).filter(p => !p.letter && !p.rule && !p.id.endsWith(':any'));
  for (const [template, least] of [['hardware', 4], ['gadget', 4], ['retro', 3], ['editor', 2]]) {
    assert.ok(of(template).every(p => !p.letter && !p.rule), `${template} has no letter or spelling twists`);
    assert.ok(qualifiers(template).length >= least, `${template} has at least ${least} qualifiers`);
  }
  assert.ok(qualifiers('git').length >= 3);
  assert.ok(qualifiers('linux').length >= 4);
  for (const template of ['git', 'linux', 'extension', 'protocol', 'htmltag', 'framework', 'database', 'tools', 'acronym', 'social', 'jargon']) {
    assert.ok(of(template).some(p => p.letter), `${template} keeps starting letters`);
    assert.ok(of(template).every(p => !p.rule), `${template} has no spelling twists`);
  }
  for (const template of ['tools', 'acronym', 'social', 'jargon']) {
    assert.ok(qualifiers(template).length >= 2, `${template} has at least 2 qualifiers`);
  }
  for (const template of ['app', 'videogame', 'company', 'concept', 'ai', 'founder', 'language', 'algorithm', 'cloud']) {
    assert.ok(of(template).some(p => p.rule), `${template} keeps spelling twists`);
  }
});

test('days follow the rules for a year', () => {
  const pool = buildPool();
  const history = [];
  for (let n = 0; n < 365; n++) {
    const date = new Date(Date.UTC(2027, 0, 1 + n)).toISOString().slice(0, 10);
    const recent = new Set(history.slice(-(REPEAT_DAYS - 1)).flat());
    const day = pickDay(date, pool, recent);
    assert.equal(new Set(day.map(p => p.template)).size, 7);
    assert.ok(day.every(p => !recent.has(p.id)), date);
    assert.deepEqual(day.map(p => p.count), day.map(p => p.count).sort((a, b) => b - a));
    history.push(day.map(p => p.id));
  }
});

test('days stored with list prompts are regenerated', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'days-')), 'test.db');
  const first = openDb(path);
  first.prepare('INSERT INTO days (date, prompts) VALUES (?, ?)').run('2027-01-01', '[{"id":"x","kind":"list"}]');
  first.prepare('INSERT INTO days (date, prompts) VALUES (?, ?)').run('2027-01-02', '[{"id":"y","kind":"open"}]');
  first.close();
  const again = openDb(path);
  assert.deepEqual(again.prepare('SELECT date FROM days').all().map(r => r.date), ['2027-01-02']);
  again.close();
});

test('a day is fixed once generated, and two weeks are made ahead', () => {
  const { game, db } = setup();
  const first = game.dayPrompts('2027-03-01');
  assert.deepEqual(game.dayPrompts('2027-03-01'), first);
  assert.ok(db.prepare("SELECT 1 FROM days WHERE date = '2027-03-15'").get());
});

test('a full round scores seven answers', async () => {
  const { game } = setup();
  const { id, date } = game.start();
  const prompts = game.dayPrompts(date);
  for (let i = 0; i < 7; i++) {
    assert.equal(game.next(id).text, prompts[i].text);
    const r = await game.answer(id, solve(prompts[i]));
    assert.ok(r.correct && [10, 15, 30, 60, 85, 100].includes(r.points), `${prompts[i].text}: ${r.reason}`);
    assert.equal(r.done, i === 6);
  }
  assert.deepEqual(game.next(id), { done: true });
});

test('the server enforces the clock and the order', async () => {
  const { game, tick } = setup();
  const { id, date } = game.start();
  const [first] = game.dayPrompts(date);
  assert.ok((await game.answer(id, solve(first))).error, 'cannot answer before the prompt is shown');
  game.next(id);
  tick((SECONDS - 5) * 1000);
  assert.equal(game.next(id).remaining, 5, 'asking again does not reset the clock');
  tick(10_000);
  const late = await game.answer(id, solve(first));
  assert.equal(late.skipped, true);
  assert.equal(late.correct, false);
});

test('wrong guesses cost nothing and only correct ones are counted', async () => {
  const { game, db } = setup();
  const { id } = game.start();
  game.next(id);
  const wrong = await game.answer(id, 'nothing-here-zzz');
  assert.equal(wrong.correct, false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM answers').get().n, 0);
  assert.equal(game.next(id).index, 0);
});

/** Opens the day's prompts until a list prompt has an answer (plain letters, 8+ long) that fits `pick`. */

test('a misspelling gets a suggestion and costs nothing', async () => {
  const judge = fakeJudge({ valid: false, suggestion: 'Zork' });
  const { game, db, id } = await atOpenPrompt(plain, { judge });
  const r = await game.answer(id, 'zrok');
  assert.deepEqual(r, { correct: false, reason: 'Not accepted.', suggestion: 'Zork' });
  assert.equal(answerCount(db), 0);
});

test('a suggestion that breaks the letter rule is dropped', async () => {
  const judge = fakeJudge({ valid: false, suggestion: 'Qqqq' });
  const { game, id, prompt } = await atOpenPrompt(p => p.letter, { judge });
  const r = await game.answer(id, `${prompt.letter}zz thing`);
  assert.equal(r.correct, false);
  assert.equal(r.suggestion, undefined);
});

test('the judge is not asked when a letter or spelling rule fails', async () => {
  const judge = fakeJudge({ valid: true, name: 'X' });
  const letter = await atOpenPrompt(p => p.letter, { judge });
  const wrongStart = letter.prompt.letter === 'z' ? 'a thing' : 'zz thing';
  assert.equal((await letter.game.answer(letter.id, wrongStart)).correct, false);
  const rule = await atOpenPrompt(p => /^(has|without):/.test(p.rule ?? ''), { judge });
  const [kind, c] = rule.prompt.rule.split(':');
  assert.equal((await rule.game.answer(rule.id, kind === 'has' ? 'qqq' : `${c}${c}${c} unlisted`)).correct, false);
  assert.equal(judge.calls, 0);
});

test('a canonical name that breaks the letter rule is refused', async () => {
  const { game, id, prompt } = await atOpenPrompt(p => p.letter, { judge: fakeJudge({ valid: true, name: 'Qqqq Wrong Start' }) });
  const l = prompt.letter === 'q' ? 'z' : prompt.letter;
  assert.equal((await game.answer(id, `${l}zz unlisted thing`)).correct, false);
});

test('when the judge is unavailable the answer is refused and nothing is recorded', async () => {
  const { game, db, id } = await atOpenPrompt(plain, { judge: fakeJudge({ unavailable: true }) });
  const r = await game.answer(id, 'zz unlisted thing');
  assert.equal(r.correct, false);
  assert.match(r.reason, /right now/, 'says it could not check, not that the answer is wrong');
  assert.equal(answerCount(db), 0);
});

test('the rarer-answer hint comes from what other players answered', async () => {
  const judge = fakeJudge({ valid: true, name: 'Zork', tier: 3 });
  const { game, db, id, prompt } = await atOpenPrompt(plain, { judge });
  const seed = db.prepare('INSERT INTO answers (prompt_id, answer, count) VALUES (?, ?, ?)');
  seed.run(prompt.id, 'Zork', 3);
  seed.run(prompt.id, 'Quill', 1);
  assert.equal((await game.answer(id, 'zork')).rarer, 'Quill');
});

test('no hint when your answer is already the rarest one given', async () => {
  const judge = fakeJudge({ valid: true, name: 'Zork', tier: 3 });
  const { game, db, id, prompt } = await atOpenPrompt(plain, { judge });
  const seed = db.prepare('INSERT INTO answers (prompt_id, answer, count) VALUES (?, ?, ?)');
  seed.run(prompt.id, 'Zork', 1);
  seed.run(prompt.id, 'Quill', 3);
  assert.equal((await game.answer(id, 'zork')).rarer, null);
});

test('one answer has one key, however it is written', () => {
  const same = [['git rebase', 'Rebase'], ["Dijkstra's algorithm", 'Dijkstra', 'dijkstras algorithm'], ['Node.js', 'node js']];
  for (const names of same) assert.equal(new Set(names.map(answerKey)).size, 1, names.join(' = '));
  for (const names of [['C', 'C++', 'C#'], ['Java', 'JavaScript']]) assert.equal(new Set(names.map(answerKey)).size, names.length, names.join(' vs '));
  assert.notEqual(answerKey('Algorithm'), '');
});

test('counts for two spellings of one answer are merged, old rows included', async () => {
  const judge = fakeJudge({ valid: true, name: 'Rebase', tier: 3 });
  const { game, db, id, prompt } = await atOpenPrompt(plain, { judge });
  const seed = db.prepare('INSERT INTO answers (prompt_id, answer, count) VALUES (?, ?, ?)');
  seed.run(prompt.id, 'git rebase', 3);
  seed.run(prompt.id, 'Rebase', 1);
  const r = await game.answer(id, 'rebase');
  assert.equal(r.players, 4);
  assert.equal(r.share, 100);
});

test('the rarer-answer hint never offers another spelling of your own answer', async () => {
  const judge = fakeJudge({ valid: true, name: 'Zork', tier: 3 });
  const { game, db, id, prompt } = await atOpenPrompt(plain, { judge });
  const seed = db.prepare('INSERT INTO answers (prompt_id, answer, count) VALUES (?, ?, ?)');
  seed.run(prompt.id, 'Zork', 3);
  seed.run(prompt.id, 'git zork', 1);
  seed.run(prompt.id, 'Quill', 1);
  assert.equal((await game.answer(id, 'zork')).rarer, 'Quill');
});

test('the judge gets the names players gave, most common first, at most ten', async () => {
  let seen;
  const judge = async (_prompt, _guess, _calls, known) => { seen = known; return { valid: true, name: 'JavaScript', tier: 1 }; };
  const { game, db, id, prompt } = await atOpenPrompt(plain, { judge });
  const seed = db.prepare('INSERT INTO answers (prompt_id, answer, count) VALUES (?, ?, ?)');
  for (let i = 0; i < 12; i++) seed.run(prompt.id, `Name ${i}`, i + 1);
  seed.run(prompt.id, 'JavaScript', 50);
  seedKey(db, prompt.id, Array.from({ length: 20 }, (_, i) => ({ name: `Key ${i}` })));
  const r = await game.answer(id, 'js');
  assert.deepEqual(seen.slice(0, 10), ['JavaScript', ...[11, 10, 9, 8, 7, 6, 5, 4, 3].map(i => `Name ${i}`)]);
  assert.ok(seen.slice(10).every(n => n.startsWith('Key ')), 'only key names follow the ten crowd names');
  assert.equal(r.name, 'JavaScript', 'a guess mapped onto a known name joins its count');
});

test('the judge gets rated answers from every tier, names both models gave first', async () => {
  let known, rated;
  const judge = async (_prompt, _guess, _calls, k, r) => { known = k; rated = r; return { valid: true, name: 'Zork', tier: 3 }; };
  const { game, db, id, prompt } = await atOpenPrompt(plain, { judge });
  const seed = db.prepare('INSERT INTO answer_key (prompt_id, key, name, tier, models) VALUES (?, ?, ?, ?, ?)');
  for (let tier = 1; tier <= 5; tier++) {
    for (let i = 0; i < 5; i++) {
      const name = `Tier${tier} ${i}`;
      seed.run(prompt.id, answerKey(name), name, tier, i < 2 ? 1 : 2);
    }
  }
  const crowd = db.prepare('INSERT INTO answers (prompt_id, answer, count) VALUES (?, ?, ?)');
  crowd.run(prompt.id, 'tier1-2', 5);
  crowd.run(prompt.id, 'Quill', 3);
  await game.answer(id, 'zork');
  assert.equal(rated.length, 12);
  assert.deepEqual(rated.slice(0, 5).map(r => r.tier), [1, 2, 3, 4, 5]);
  assert.deepEqual(rated[0], { name: 'Tier1 2', tier: 1 });
  for (let tier = 1; tier <= 5; tier++) {
    const names = rated.filter(r => r.tier === tier).map(r => r.name);
    assert.deepEqual(names.slice(0, 2), [`Tier${tier} 2`, `Tier${tier} 3`]);
  }
  assert.deepEqual(known.slice(0, 2), ['tier1-2', 'Quill'], 'crowd names lead');
  assert.ok(!known.includes('Tier1 2'), 'a key name the crowd already covers is not repeated');
});

function seedKey(db, promptId, rows) {
  const seed = db.prepare('INSERT INTO answer_key (prompt_id, key, name, tier, models) VALUES (?, ?, ?, ?, ?)');
  for (const { name, tier = 3, models = 2 } of rows) seed.run(promptId, answerKey(name), name, tier, models);
}

/** The `known` and `rated` lists the judge gets on a prompt with this key. */
async function judgeLists(rows) {
  let lists;
  const judge = async (_prompt, _guess, _calls, known, rated) => { lists = { known, rated }; return { valid: true, name: 'Zork', tier: 3 }; };
  const { game, db, id, prompt } = await atOpenPrompt(plain, { judge });
  seedKey(db, prompt.id, rows);
  await game.answer(id, 'zork');
  return lists;
}

test('the judge gets every key name it is not already rating against, up to 40', async () => {
  const rows = count => Array.from({ length: count }, (_, i) => ({ name: `Key ${i}`, tier: i % 5 + 1 }));
  const { known, rated } = await judgeLists(rows(20));
  const inRated = new Set(rated.map(r => r.name));
  assert.deepEqual([...known].sort(), rows(20).map(r => r.name).filter(n => !inRated.has(n)).sort());
  assert.equal((await judgeLists(rows(60))).known.length, 40);
});

test('an alias of a key name outside the rated ones still scores its key tier', async () => {
  const judge = async (_prompt, _guess, _calls, known) => ({ valid: true, name: known.includes('Visual Studio Code') ? 'Visual Studio Code' : 'VS Code', tier: 1 });
  const { game, db, id, prompt } = await atOpenPrompt(plain, { judge });
  seedKey(db, prompt.id, [...Array.from({ length: 19 }, (_, i) => ({ name: `Editor ${i}`, tier: 1 })), { name: 'Visual Studio Code', tier: 1 }]);
  assert.equal((await game.answer(id, 'vs code')).points, TIER_POINTS[0]);
});

test('names only one model gave are rated against only when their tier has no other', async () => {
  const { rated } = await judgeLists([
    { name: 'Agreed', tier: 1 },
    { name: 'Alone beside agreed', tier: 1, models: 1 },
    { name: 'Alone 1', tier: 4, models: 1 },
    { name: 'Alone 2', tier: 4, models: 1 },
  ]);
  assert.deepEqual(rated, [{ name: 'Agreed', tier: 1 }, { name: 'Alone 1', tier: 4 }]);
});

test('when the day\'s checks are used up the player is told to come back tomorrow', async () => {
  const { game, id } = await atOpenPrompt(plain, { judge: fakeJudge({ unavailable: true, capped: true }) });
  assert.equal((await game.answer(id, 'zz thing')).reason, "Today's checks are used up. Come back tomorrow.");
});

test('each player\'s round adds to the player counts once', async () => {
  const { game, db } = setup({ judge: fakeJudge({ valid: true, name: 'Zork', tier: 3 }) });
  const counted = () => db.prepare('SELECT COALESCE(SUM(count), 0) AS n FROM answers').get().n;
  const play = async player => {
    const { id, date } = game.start(player);
    const [first] = game.dayPrompts(date);
    game.next(id);
    return game.answer(id, solve(first));
  };
  assert.ok((await play('player-1')).correct);
  assert.equal(counted(), 1);
  await play('player-2');
  assert.equal(counted(), 2);
  await play(undefined);
  assert.equal(counted(), 3, 'a round with no player id counts');
});

test('a player gets one round a day: starting again returns it, with its results and running clock', async () => {
  const { game, db, tick } = setup({ judge: fakeJudge({ valid: true, name: 'Zork', tier: 3 }) });
  const first = game.start('player-1');
  assert.deepEqual(first.results, []);
  game.next(first.id);
  const { points } = await game.answer(first.id, solve(game.dayPrompts(first.date)[0]));
  game.next(first.id);
  game.skip(first.id);
  game.next(first.id);
  tick(10_000);
  const again = game.start('player-1');
  assert.equal(again.id, first.id);
  assert.deepEqual(again.results, [{ name: 'Zork', points }, { name: null, points: 0 }]);
  assert.equal(game.next(again.id).index, 2);
  assert.equal(game.next(again.id).remaining, SECONDS - 10, 'a reload does not reset the clock');
  assert.notEqual(game.start('player-2').id, first.id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM plays').get().n, 2);
});

test('a finished round stays finished all day, and the next day brings a new one', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'daily-')), 'test.db');
  let time = Date.parse('2027-03-01T05:00:00Z');
  const make = () => createGame({ db: openDb(path), fetcher: registry(500), now: () => time });
  const game = make();
  const { id } = game.start('p');
  for (let i = 0; i < 7; i++) { game.next(id); game.skip(id); }
  time = Date.parse('2027-03-02T04:59:59Z');
  const again = make().start('p');
  assert.equal(again.id, id, 'after a restart too');
  assert.equal(again.results.length, 7);
  assert.deepEqual(game.next(id), { done: true });
  time += 1000;
  const tomorrow = game.start('p');
  assert.equal(tomorrow.date, '2027-03-02');
  assert.deepEqual(tomorrow.results, []);
});

test('a player who played before rounds were remembered gets one more, uncounted', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'plays-')), 'old.db');
  const old = new DatabaseSync(path);
  old.exec("CREATE TABLE plays (date TEXT, player TEXT, PRIMARY KEY (date, player)); INSERT INTO plays VALUES ('2027-03-01', 'p')");
  old.close();
  const db = openDb(path);
  const game = createGame({ db, now: () => Date.parse('2027-03-01T12:00:00Z'), judge: fakeJudge({ valid: true, name: 'Zork', tier: 3 }) });
  const { id, date } = game.start('p');
  game.next(id);
  assert.ok((await game.answer(id, solve(game.dayPrompts(date)[0]))).correct);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM answers').get().n, 0);
  assert.equal(game.start('p').id, id);
});

test('a restart resumes a round with the same prompt and deadline', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'sessions-')), 'test.db');
  let time = Date.parse('2027-03-01T12:00:00Z');
  const make = () => createGame({ db: openDb(path), fetcher: registry(500), now: () => time, judge: fakeJudge({ unavailable: true }) });
  const first = make();
  const { id } = first.start('p');
  const shown = first.next(id);
  time += 5000;
  const after = make().next(id);
  assert.equal(after.text, shown.text);
  assert.equal(after.remaining, SECONDS - 5);
});

test('an answer reports how many players gave it before, even when the share rounds to 0', async () => {
  const { game, db, id, prompt } = await atOpenPrompt(plain, { judge: fakeJudge({ valid: true, name: 'Zed', tier: 3 }) });
  const add = db.prepare('INSERT INTO answers (prompt_id, answer, count) VALUES (?, ?, ?)');
  add.run(prompt.id, 'Popular', 300);
  add.run(prompt.id, 'zed', 1);
  const r = await game.answer(id, 'zed');
  assert.equal(r.share, 0);
  assert.equal(r.same, 1);
});

test('a long pause between prompts costs no time: the clock starts at next', () => {
  const { game, tick } = setup();
  const { id } = game.start();
  game.next(id);
  game.skip(id);
  tick(50 * 60_000);
  assert.equal(game.next(id).remaining, SECONDS);
});

test('a round stays open through the 25-hour day when the clocks go back', () => {
  let time = Date.parse('2027-11-07T04:00:00Z');
  const game = createGame({ db: openDb(':memory:'), now: () => time });
  const { id } = game.start('p');
  time = Date.parse('2027-11-08T04:59:00Z');
  assert.equal(game.start('p').id, id);
});

test('a session older than a day is gone, after a restart too', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'sessions-')), 'test.db');
  let time = Date.parse('2027-03-01T12:00:00Z');
  const make = () => createGame({ db: openDb(path), fetcher: registry(500), now: () => time });
  const game = make();
  const { id } = game.start('p');
  time += 25 * 3_600_000 + 1;
  assert.equal(game.next(id).error, 'unknown session');
  assert.equal(make().next(id).error, 'unknown session');
});

test('days never use a banned prompt or one that failed the depth check', () => {
  const pool = buildPool();
  const banned = pool.filter(p => p.template === 'videogame').map(p => p.id);
  const { game, db } = setup({ banned });
  const low = db.prepare("INSERT INTO depth (prompt_id, agreed, easy, mid, rare, models, tries, at) VALUES (?, 3, 1, 1, 1, 'judge/m1,gemini/m2', 1, 0)");
  for (const p of pool.filter(p => p.template === 'app')) low.run(p.id);
  const used = game.dayPrompts('2027-03-01').concat(game.dayPrompts('2027-03-10'));
  assert.ok(used.every(p => p.template !== 'videogame' && p.template !== 'app'));
});

test('play statistics count accepted, rejected and skipped answers per prompt', async () => {
  const { game, db, id, prompt } = await atOpenPrompt(plain, { judge: fakeJudge({ valid: false }) });
  await game.answer(id, 'zz wrong');
  game.skip(id);
  const row = db.prepare('SELECT accepted, rejected, skipped FROM prompt_stats WHERE prompt_id = ?').get(prompt.id);
  assert.deepEqual({ ...row }, { accepted: 0, rejected: 1, skipped: 1 });
  const ok = await atOpenPrompt(plain, { judge: fakeJudge({ valid: true, name: 'Zork', tier: 2 }) });
  await ok.game.answer(ok.id, 'zork');
  assert.equal(ok.db.prepare('SELECT accepted FROM prompt_stats WHERE prompt_id = ?').get(ok.prompt.id).accepted, 1);
});

async function atPackagePrompt({ game, tick }) {
  for (let day = 0; day < 60; day++, tick(86_400_000)) {
    const { id, date } = game.start();
    const prompts = game.dayPrompts(date);
    if (!prompts.some(p => p.kind === 'package')) continue;
    for (const prompt of prompts) {
      game.next(id);
      if (prompt.kind === 'package') return { id, prompt };
      game.skip(id);
    }
  }
  assert.fail('no package prompt in 60 days');
}

test('packages: unused ones are refused, outages are reported', async () => {
  for (const [options, pattern] of [
    [{ downloads: 3 }, /almost nobody/],
    [{ fetcher: async () => { throw new Error('offline'); } }, /not answering/],
  ]) {
    const setting = setup(options);
    const { game } = setting;
    const { id, prompt } = await atPackagePrompt(setting);
    assert.match((await game.answer(id, solve(prompt))).reason, pattern);
  }
});

test('the web server serves only the page and never leaks files', async t => {
  const { game } = setup();
  const app = createApp(game).listen(0);
  t.after(() => app.close());
  const base = `http://127.0.0.1:${app.address().port}`;
  assert.equal((await fetch(base + '/')).status, 200);
  for (const path of ['/lib/prompts.js', '/lib/game.js', '/../server.js', '/stackillion.db']) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
  const { id } = await (await fetch(base + '/api/start', { method: 'POST' })).json();
  const open = await (await fetch(base + '/api/next', { method: 'POST', body: JSON.stringify({ id }) })).json();
  assert.deepEqual(Object.keys(open).sort(), ['index', 'remaining', 'seconds', 'text', 'total']);
  assert.equal((await fetch(base + '/api/answer', { method: 'POST', body: '{bad' })).status, 400);
});

test('each day gets a stack number counted from launch', () => {
  const numberOn = iso => {
    const game = createGame({ db: openDb(':memory:'), fetcher: registry(500), now: () => Date.parse(iso) });
    return game.start().number;
  };
  assert.equal(numberOn('2026-12-24T10:00:00Z'), 1);
  assert.equal(numberOn('2026-12-25T10:00:00Z'), 2);
  assert.equal(numberOn('2027-03-01T12:00:00Z'), 68);
  assert.equal(numberOn('2026-12-01T10:00:00Z'), 1, 'before launch it still shows the first day');
});

test('product topics name answers by product line', () => {
  const pool = buildPool();
  const products = new Set(['gadget', 'retro', 'console', 'device', 'part', 'product']);
  const lined = pool.filter(p => products.has(p.template));
  assert.ok(lined.length >= 3 && lined.every(p => p.lines === true));
  assert.ok(pool.filter(p => !products.has(p.template)).every(p => !('lines' in p)));
});

test('the database waits for a lock instead of failing at once', () => {
  const db = openDb(':memory:');
  const [timeout] = Object.values(db.prepare('PRAGMA busy_timeout').get());
  assert.equal(timeout, 5000, 'a write during a snapshot would fail with "database is locked"');
});

/** A new player's round, skipped forward to `prompt`, with their answer to it. */
async function playerAnswers(game, prompt, guess, player) {
  const { id } = game.start(player);
  while (game.next(id).text !== prompt.text) game.skip(id);
  return game.answer(id, guess);
}

test('everyone who gives an answer gets the points the first player got', async () => {
  const { game, id, prompt } = await atOpenPrompt(plain, { judge: fakeJudge({ valid: true, name: 'Zork', tier: 4 }) });
  const results = [await game.answer(id, 'zork')];
  for (let n = 2; n <= 30; n++) results.push(await playerAnswers(game, prompt, 'zork', `player-${n}`));
  assert.deepEqual([1, 2, 5, 30].map(n => results[n - 1].points), [85, 85, 85, 85]);
});

test('two spellings of one answer score the same, whatever the judge says the second time', async () => {
  const judge = async (_p, guess) => ({ valid: true, name: guess, tier: guess === 'VS Code' ? 2 : 5 });
  const { game, id, prompt } = await atOpenPrompt(plain, { judge });
  assert.equal((await game.answer(id, 'VS Code')).points, 30);
  assert.equal((await playerAnswers(game, prompt, 'vscode')).points, 30);
});

test('two answers judged at the same moment get the same points', async () => {
  let tier = 0;
  const judge = async () => ({ valid: true, name: 'Zork', tier: ++tier });
  const { game, id, prompt } = await atOpenPrompt(plain, { judge });
  const other = game.start().id;
  while (game.next(other).text !== prompt.text) game.skip(other);
  const [a, b] = await Promise.all([game.answer(id, 'zork'), game.answer(other, 'zork')]);
  assert.equal(a.points, b.points);
});

test('changing the answer key at midday leaves points already given alone', async () => {
  const { game, db, id, prompt } = await atOpenPrompt(plain, { judge: fakeJudge({ valid: true, name: 'Zork', tier: 3 }) });
  seedKey(db, prompt.id, [{ name: 'Zork', tier: 2 }]);
  assert.equal((await game.answer(id, 'zork')).points, 30);
  db.prepare('UPDATE answer_key SET tier = 5 WHERE prompt_id = ?').run(prompt.id);
  assert.equal((await playerAnswers(game, prompt, 'zork')).points, 30);
});

test('a live rating stands on later dates', async () => {
  let tier = 2;
  const judge = async () => ({ valid: true, name: 'Zork', tier });
  const { game, db, tick, id, prompt } = await atOpenPrompt(plain, { judge });
  assert.equal((await game.answer(id, 'zork')).points, 30);
  const today = game.start().date;
  tick(86_400_000);
  const later = new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10);
  db.prepare('INSERT OR REPLACE INTO days (date, prompts) VALUES (?, ?)').run(later, JSON.stringify(game.dayPrompts(today)));
  tier = 5;
  assert.equal((await playerAnswers(game, prompt, 'zork')).points, 30);
});

test('fixed points leave the player share, count and rarer hint as they were', async () => {
  const { game, db, id, prompt } = await atOpenPrompt(plain, { judge: fakeJudge({ valid: true, name: 'Zork', tier: 3 }) });
  const seed = db.prepare('INSERT INTO answers (prompt_id, answer, count) VALUES (?, ?, ?)');
  seed.run(prompt.id, 'Zork', 3);
  seed.run(prompt.id, 'Quill', 1);
  const r = await game.answer(id, 'zork');
  assert.deepEqual([r.points, r.share, r.same, r.players, r.rarer], [60, 75, 3, 4, 'Quill']);
});

test('a package answer keeps its points when its download count changes that day', async () => {
  let downloads = 500;
  const { game, db, tick } = setup({ fetcher: url => registry(downloads)(url) });
  const first = await atPackagePrompt({ game, tick });
  const guess = solve(first.prompt);
  const { points } = await game.answer(first.id, guess);
  downloads = 500_000_000;
  db.exec('DELETE FROM cache');
  assert.equal((await playerAnswers(game, first.prompt, guess)).points, points);
});

test('saved points are dropped after a week', () => {
  const { game, db } = setup();
  const add = db.prepare("INSERT INTO answer_points (date, prompt_id, key, points) VALUES (?, 'p', 'k', 10)");
  for (const date of ['2027-02-21', '2027-02-22', '2027-03-01']) add.run(date);
  game.start();
  assert.deepEqual(db.prepare('SELECT date FROM answer_points ORDER BY date').all().map(r => r.date), ['2027-02-22', '2027-03-01']);
});

const POOL = buildPool();
const ids = day => day.map(p => p.id);
const dayAfter = (date, n) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);
const storedDay = (db, date) => JSON.parse(db.prepare('SELECT prompts FROM days WHERE date = ?').get(date).prompts);
const storeDay = (db, date, day) => db.prepare('INSERT OR REPLACE INTO days (date, prompts) VALUES (?, ?)').run(date, JSON.stringify(day));
const failDepth = (db, id) => db.prepare("INSERT INTO depth (prompt_id, agreed, easy, mid, rare, models, tries, at) VALUES (?, 3, 1, 1, 1, 'judge/m1,gemini/m2', 1, 0)").run(id);
const allBut = (...allowed) => ids(POOL).filter(id => !ids(allowed.flat()).includes(id));

/** A day built from [twist, casual] pairs, one topic each, easiest first. */
function dayOf(specs, taken = []) {
  const day = [];
  for (const [twist, casual] of specs) {
    day.push(POOL.find(p => p.twist === twist && p.casual === casual && !taken.includes(p) && !day.some(d => d.template === p.template)));
  }
  return day.sort((a, b) => b.count - a.count);
}

/** Candidates with this twist, in topics the day has not used. */
const spares = (day, twist, casual) => POOL.filter(p => p.twist === twist && p.casual === casual && !day.some(d => d.template === p.template));

const MIXED = [['does', false], ['does', false], ['pop', true], ['when', true], ['plain', false], ['place', true], ['spelling', false]];

/** Stores `day` two days ahead, bans its plain prompt and everything outside the day and `allowed`, and repairs. */
function repairPlain(day, allowed) {
  const { game, db } = setup({ banned: allBut(day.filter(p => p.twist !== 'plain'), allowed) });
  storeDay(db, '2027-03-03', day);
  const swapped = game.repairDays();
  return { swapped, after: storedDay(db, '2027-03-03') };
}

test('failing and banned prompts are swapped out of future days, one for one', () => {
  const { game, db } = setup();
  game.dayPrompts('2027-03-01');
  const today = storedDay(db, '2027-03-01');
  const before = storedDay(db, '2027-03-05');
  const [failing, banned] = [before[1], before[4]];
  failDepth(db, failing.id);
  failDepth(db, today[0].id);
  const repairing = createGame({ db, now: () => Date.parse('2027-03-01T12:00:00Z'), banned: [banned.id] });
  assert.ok(repairing.repairDays() >= 2);
  const after = storedDay(db, '2027-03-05');
  const kept = before.filter(p => p !== failing && p !== banned);
  assert.deepEqual(after.filter(p => ids(kept).includes(p.id)), kept);
  assert.equal(after.length, 7);
  assert.ok(![failing.id, banned.id].some(id => ids(after).includes(id)));
  assert.ok(followsMix(after));
  assert.deepEqual(after.map(p => p.count), after.map(p => p.count).sort((a, b) => b - a));
  assert.deepEqual(storedDay(db, '2027-03-01'), today);
  const around = [];
  for (let n = -REPEAT_DAYS + 1; n < REPEAT_DAYS; n++) {
    const row = n && db.prepare('SELECT prompts FROM days WHERE date = ?').get(dayAfter('2027-03-05', n));
    if (row) around.push(...ids(JSON.parse(row.prompts)));
  }
  assert.ok(after.filter(p => !kept.some(k => k.id === p.id)).every(p => !around.includes(p.id)));
  assert.equal(repairing.repairDays(), 0);
});

test('a prompt is left in place when nothing can replace it', () => {
  const { game, db } = setup({ banned: ids(POOL) });
  const day = dayOf(MIXED);
  storeDay(db, '2027-03-03', day);
  assert.equal(game.repairDays(), 0);
  assert.deepEqual(storedDay(db, '2027-03-03'), JSON.parse(JSON.stringify(day)));
});

test('a replacement is not used within 29 days either side', () => {
  const day = dayOf(MIXED);
  const only = spares(day, 'plain', false)[0];
  for (const [offset, swaps] of [[-29, 0], [29, 0], [-30, 1], [30, 1]]) {
    const { game, db } = setup({ banned: allBut(day.filter(p => p.twist !== 'plain'), only) });
    storeDay(db, '2027-04-15', day);
    storeDay(db, dayAfter('2027-04-15', offset), [only]);
    assert.equal(game.repairDays(), swaps, `${offset} days away`);
  }
});

test('a replacement that keeps the mix is chosen over a third of one twist', () => {
  const day = dayOf(MIXED);
  const fine = spares(day, 'look', false)[0];
  const { swapped, after } = repairPlain(day, [...spares(day, 'does', false), fine]);
  assert.equal(swapped, 1);
  assert.ok(ids(after).includes(fine.id));
});

test('a third of one twist is better than a prompt with too few answers', () => {
  const day = dayOf(MIXED);
  const { swapped, after } = repairPlain(day, spares(day, 'does', false));
  assert.equal(swapped, 1);
  assert.equal(after.filter(p => p.twist === 'does').length, 3);
});

test('a swap that would leave too few casual prompts is not made', () => {
  const day = dayOf([['does', false], ['does', false], ['pop', true], ['when', false], ['plain', true], ['place', false], ['spelling', false]]);
  const { swapped, after } = repairPlain(day, spares(day, 'look', false));
  assert.ok(spares(day, 'look', false).length);
  assert.equal(swapped, 0);
  assert.deepEqual(ids(after), ids(day));
});

test('a day saved before the mix gets no new spelling prompt, and its kept prompts stay as stored', () => {
  const old = dayOf(Array(7).fill(['spelling', false])).map(({ twist, casual, ...p }) => p);
  const { game, db } = setup({ banned: [old[2].id] });
  storeDay(db, '2027-03-03', old);
  assert.equal(game.repairDays(), 1);
  const after = storedDay(db, '2027-03-03');
  const kept = old.filter((_, i) => i !== 2);
  assert.deepEqual(after.filter(p => ids(kept).includes(p.id)), kept);
  const added = after.find(p => !ids(kept).includes(p.id));
  assert.notEqual(added.twist, 'spelling');
  assert.ok(!kept.some(p => p.template === added.template));
});

test('days are repaired after a vetting, and a failed repair does not stop the next one', async t => {
  const results = ['busy', 'vetted', 'vetted'];
  let repairs = 0;
  const logged = t.mock.method(console, 'log', () => {});
  const failed = t.mock.method(console, 'error', () => {});
  const tick = () => vetAndRepair(
    { vetNext: async () => results.shift() },
    { repairDays: () => { if (!repairs++) throw new Error('locked'); return 2; } },
  );
  await tick();
  assert.equal(repairs, 0);
  await tick();
  await tick();
  assert.equal(repairs, 2);
  assert.equal(failed.mock.callCount(), 1);
  assert.equal(logged.mock.callCount(), 1);
});

test('a skip that arrives after its prompt closed does not cost the next prompt', async () => {
  const { game, id } = await atOpenPrompt(plain, { judge: fakeJudge({ valid: true, name: 'Zork', tier: 2 }) });
  const { index } = game.next(id);
  await game.answer(id, 'zork');
  assert.equal(game.skip(id).skipped, true);
  assert.equal(game.next(id).index, index + 1);
});

test('packages whose names differ only by a hyphen or a plural keep their own points', async () => {
  const { game, db } = setup({ fetcher: url => registry(url.includes('requests') ? 60 : 500_000_000)(url) });
  const any = game.pool.find(p => p.id === 'package:npm-any');
  db.prepare('INSERT INTO days (date, prompts) VALUES (?, ?)').run('2027-03-01', JSON.stringify([any, ...game.pool.slice(0, 6)]));
  assert.equal((await playerAnswers(game, any, 'requests')).points, 100);
  assert.equal((await playerAnswers(game, any, 'request')).points, 10);
});

test('a missing download count does not fix the points of a package for the day', async () => {
  let downloads = null;
  const { game, db, tick } = setup({ fetcher: async url => url.includes('api.npmjs.org') || url.includes('pypistats.org')
    ? (downloads == null ? reply(503) : registry(downloads)(url)) : registry(1)(url) });
  const first = await atPackagePrompt({ game, tick });
  const guess = solve(first.prompt);
  assert.equal((await game.answer(first.id, guess)).points, 30);
  downloads = 500_000_000;
  db.exec('DELETE FROM cache');
  assert.equal((await playerAnswers(game, first.prompt, guess)).points, 10);
});

test('a new round reads only recent days, however long the game has run', () => {
  const { game, db, tick } = setup();
  tick(400 * 86_400_000);
  game.start();
  const { first, n } = db.prepare('SELECT MIN(date) AS first, COUNT(*) AS n FROM days').get();
  assert.ok(n < 60, `${n} days from ${first}`);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { findEntry, blend, packageBase, oneTypo, tierPoints, matchEntry, snapToTier, CLEVER_POINTS } from '../lib/match.js';
import { createGame, openDb, SECONDS } from '../lib/game.js';
import { buildPool, pickDay, answersFor, MIN_ANSWERS, REPEAT_DAYS } from '../lib/prompts.js';
import { lists } from '../data/lists.js';
import { createApp } from '../server.js';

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
  const game = createGame({ db, fetcher: options.fetcher ?? registry(options.downloads ?? 500), now: () => time, judge });
  return { game, db, tick: ms => { time += ms; } };
}

/** A valid answer for whatever prompt is open. */
function solve(prompt) {
  if (prompt.kind === 'list') return answersFor(prompt)[0].name;
  if (prompt.kind === 'open') {
    // A name with no vowels (safe for "without" rules) that carries the marker the default fake judge accepts.
    const [kind, value] = (prompt.rule ?? ':').split(':');
    let name = `${prompt.letter ?? 'z'}${kind === 'has' ? value : ''}xqk${kind === 'words' ? ' wvk' : ''}`;
    while (kind === 'long' && name.length < Number(value)) name += 'xvk';
    return name;
  }
  return `${prompt.letter ?? 'p'}-sample`;
}

test('matching accepts aliases and one typo, but not other words', () => {
  assert.equal(findEntry(lists.databases, 'postgres').name, 'PostgreSQL');
  assert.equal(findEntry(lists.databases, ' PostgreSLQ ').name, 'PostgreSQL');
  assert.equal(findEntry(lists.extensions, '.PNG').name, 'png');
  assert.equal(findEntry(lists.htmlTags, '<div>').name, 'div');
  assert.equal(findEntry(lists.gitCommands, 'git commit').name, 'commit');
  assert.equal(findEntry(lists.languages, 'Jaav'), null, 'short words get no typo allowance');
  assert.equal(findEntry(lists.httpCodes, '4040'), null);
  assert.equal(findEntry(lists.databases, 'banana'), null);
  assert.ok(oneTypo('python', 'pyhton') && oneTypo('python', 'pythn') && !oneTypo('python', 'typhoon'));
});

test('scores run from 10 to 100 and move with what players say', () => {
  assert.equal(packageBase(500_000_000), 10);
  assert.equal(packageBase(60), 100);
  assert.equal(packageBase(null), 40);
  assert.equal(blend(100), 100, 'no players yet: starting score');
  assert.ok(blend(100, 500, 500, 600) < 20, 'a popular "rare" answer loses value');
  assert.ok(blend(10, 1, 500, 600) > 80, 'a neglected "common" answer gains value');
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

test('tiers score 10, 30, 60, 85, 100 and joke answers score 15', () => {
  const pts = name => tierPoints(findEntry(lists.languages, name));
  assert.deepEqual(['Python', 'Go', 'Scala', 'Julia', 'Nim'].map(pts), [10, 30, 60, 85, 100]);
  assert.equal(pts('Brainfuck'), 15, 'a joke answer scores as "too clever" whatever its tier');
});

test('matchEntry accepts typos and formatting', () => {
  const name = (list, guess) => matchEntry(lists[list], guess).entry?.name;
  assert.equal(name('languages', 'kotlen'), 'Kotlin');
  assert.equal(name('gitCommands', 'cherry_pick'), 'cherry-pick');
  assert.equal(name('gitCommands', 'cherrypick'), 'cherry-pick');
  assert.equal(name('algorithms', 'djikstra'), 'Dijkstra');
  assert.equal(name('algorithms', 'dijkstras'), 'Dijkstra');
  assert.equal(name('algorithms', 'breadth first search'), 'breadth-first search');
});

test('matchEntry refuses unsafe matches', () => {
  assert.equal(matchEntry(lists.languages, 'java').entry.name, 'Java', 'never JavaScript');
  assert.equal(matchEntry(lists.httpCodes, '4040').entry, undefined);
  assert.deepEqual(matchEntry(lists.languages, '...'), {});
  assert.deepEqual(matchEntry(lists.languages, ''), {});
  const tie = [{ name: 'abcdefg', aliases: [], tier: 0, tags: [] }, { name: 'abcdefh', aliases: [], tier: 0, tags: [] }];
  assert.equal(matchEntry(tie, 'abcdefx').entry, undefined, 'a tie accepts neither');
  const c = ['c', 'c++', 'c#'].map(g => matchEntry(lists.languages, g).entry?.name);
  assert.deepEqual(c, ['C', 'C++', 'C#']);
});

test('matchEntry suggests near misses', () => {
  const r = matchEntry(lists.algorithms, 'topologicl sorrtt');
  assert.equal(r.entry, undefined);
  assert.equal(r.suggestion?.name, 'topological sort');
  assert.deepEqual(matchEntry(lists.algorithms, 'zzzzzzzz'), {});
});

test('the judge rating sets the points of an unlisted or open answer', async () => {
  const points = async verdict => {
    const { game, id } = await atPrompt(plain, { judge: fakeJudge(verdict) });
    return (await game.answer(id, 'zz unlisted thing')).points;
  };
  assert.equal(await points({ valid: true, name: 'A', tier: 1 }), 10);
  assert.equal(await points({ valid: true, name: 'B', tier: 3 }), 60);
  assert.equal(await points({ valid: true, name: 'C', tier: 5 }), 100);
  assert.equal(await points({ valid: true, name: 'D' }), 60, 'unrated answers get the middle level');
  assert.equal(await points({ valid: true, name: 'E', tier: 5, joke: true }), 15, 'a joke answer is "too clever" whatever its tier');
});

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
  assert.fail('no day has an open prompt like that');
}

test('open prompts are scored by the judge and never use a list', async () => {
  const judge = fakeJudge({ valid: true, name: 'Zork', tier: 4 });
  const { game, id } = await atOpenPrompt(p => !p.letter && !p.rule, { judge });
  const r = await game.answer(id, 'zork');
  assert.ok(r.correct);
  assert.equal(r.name, 'Zork');
  assert.equal(r.points, 85);
  assert.equal(judge.calls, 1);
});

test('open prompts check their letter rule in code before asking the judge', async () => {
  const judge = fakeJudge({ valid: true, name: 'Zork', tier: 4 });
  const { game, id, prompt } = await atOpenPrompt(p => p.letter && p.letter !== 'z', { judge });
  const r = await game.answer(id, 'zork');
  assert.equal(r.correct, false);
  assert.match(r.reason, new RegExp(`start with ${prompt.letter.toUpperCase()}`));
  assert.equal(judge.calls, 0);
});

test('the pool has open tech-culture topics next to the list topics', () => {
  const pool = buildPool();
  const open = pool.filter(p => p.kind === 'open');
  assert.ok(new Set(open.map(p => p.template)).size >= 8, 'at least eight open topics');
  assert.ok(open.every(p => p.text.startsWith('Name ') && p.count > 0));
  assert.ok(pool.filter(p => p.kind === 'list').length > 300, 'list topics are untouched');
});

test('every prompt has enough answers, and days follow the rules for a year', () => {
  const pool = buildPool();
  for (const p of pool.filter(p => p.kind === 'list')) assert.ok(answersFor(p).length >= MIN_ANSWERS, p.text);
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
async function atListPrompt(game) {
  const { id, date } = game.start();
  for (const prompt of game.dayPrompts(date)) {
    game.next(id);
    const entry = prompt.kind === 'list' && answersFor(prompt).find(i => /^[a-z]{8,}$/i.test(i.name));
    if (entry) return { id, prompt, entry };
    game.skip(id);
  }
  assert.fail('the day has a list prompt with a long plain answer');
}

test('a typo is scored as the real answer', async () => {
  const typo = name => name.slice(0, 2) + name[3] + name[2] + name.slice(4);
  const b = setup();
  const exactRun = await atListPrompt(b.game);
  const exact = await b.game.answer(exactRun.id, exactRun.entry.name);
  const c = setup();
  const typoRun = await atListPrompt(c.game);
  const r = await c.game.answer(typoRun.id, typo(typoRun.entry.name));
  assert.ok(r.correct, 'the typo is accepted');
  assert.equal(r.name, typoRun.entry.name, 'counted as the canonical entry');
  assert.equal(r.points, exact.points, 'same points as the exact answer');
});

test('a near miss returns a suggestion and costs nothing', async () => {
  const { game, db } = setup();
  const { id, entry } = await atListPrompt(game);
  const far = [...entry.name].map((ch, i) => [1, 3, 5].includes(i) ? (ch === 'q' ? 'z' : 'q') : ch).join('');
  const r = await game.answer(id, far);
  assert.equal(r.correct, false);
  assert.equal(r.suggestion, entry.name);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM answers').get().n, 0);
  assert.ok((await game.answer(id, r.suggestion)).correct, 'the suggestion is then an ordinary answer');
});

/** A fake judge that returns `verdict` and counts how often it is asked. */
const fakeJudge = verdict => { const f = async () => { f.calls++; return verdict; }; f.calls = 0; return f; };

/** Opens days (up to 40) until a list prompt that fits `pred` is open. */
async function atPrompt(pred, options) {
  for (let day = 0; day < 40; day++) {
    const s = setup(options);
    s.tick(day * 86_400_000);
    const { id, date } = s.game.start();
    for (const prompt of s.game.dayPrompts(date)) {
      s.game.next(id);
      if (prompt.kind === 'list' && pred(prompt)) return { ...s, id, prompt };
      s.game.skip(id);
    }
  }
  assert.fail('no day has a prompt like that');
}
const plain = p => !p.letter && !p.rule;

test('an unlisted answer the judge accepts scores by its rating', async () => {
  const judge = fakeJudge({ valid: true, name: 'Zz Unlisted Thing', tier: 4 });
  const { game, db, id } = await atPrompt(plain, { judge });
  const r = await game.answer(id, 'zz unlisted thing');
  assert.ok(r.correct);
  assert.equal(r.name, 'Zz Unlisted Thing');
  assert.equal(r.points, 85);
  assert.equal(db.prepare('SELECT count FROM answers WHERE answer = ?').get('Zz Unlisted Thing').count, 1);
});

test('list answers and near misses never call the judge', async () => {
  const judge = fakeJudge({ valid: true, name: 'X' });
  const a = setup({ judge });
  const { id, entry } = await atListPrompt(a.game);
  const far = [...entry.name].map((ch, i) => [1, 3, 5].includes(i) ? (ch === 'q' ? 'z' : 'q') : ch).join('');
  assert.equal((await a.game.answer(id, far)).suggestion, entry.name);
  assert.ok((await a.game.answer(id, entry.name)).correct);
  assert.equal(judge.calls, 0);
});

test('the judge is not asked when a letter or spelling rule fails', async () => {
  const judge = fakeJudge({ valid: true, name: 'X' });
  const letter = await atPrompt(p => p.letter, { judge });
  const wrongStart = letter.prompt.letter === 'z' ? 'a thing' : 'zz thing';
  const r1 = await letter.game.answer(letter.id, wrongStart);
  assert.equal(r1.correct, false);
  const rule = await atPrompt(p => p.rule?.startsWith('without:'), { judge });
  const c = rule.prompt.rule.split(':')[1];
  const r2 = await rule.game.answer(rule.id, `${c}${c}${c} unlisted`);
  assert.equal(r2.correct, false);
  assert.equal(judge.calls, 0);
});

test('a canonical name that breaks the letter rule is refused', async () => {
  const { game, id, prompt } = await atPrompt(p => p.letter, { judge: fakeJudge({ valid: true, name: 'Qqqq Wrong Start' }) });
  const l = prompt.letter === 'q' ? 'z' : prompt.letter;
  const r = await game.answer(id, `${l}zz unlisted thing`);
  assert.equal(r.correct, false);
});

test('when the judge is unavailable the answer is refused and nothing is recorded', async () => {
  const { game, db, id } = await atPrompt(plain, { judge: fakeJudge({ unavailable: true }) });
  const r = await game.answer(id, 'zz unlisted thing');
  assert.equal(r.correct, false);
  assert.match(r.reason, /right now/, 'says it could not check, not that the answer is wrong');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM answers').get().n, 0);
});

async function atPackagePrompt(game) {
  const { id, date } = game.start();
  for (const prompt of game.dayPrompts(date)) {
    game.next(id);
    if (prompt.kind === 'package') return { id, prompt };
    game.skip(id);
  }
  assert.fail('every day has a package prompt');
}

test('packages: unused ones are refused, outages are reported', async () => {
  for (const [options, pattern] of [
    [{ downloads: 3 }, /almost nobody/],
    [{ fetcher: async () => { throw new Error('offline'); } }, /not answering/],
  ]) {
    const { game } = setup(options);
    const { id, prompt } = await atPackagePrompt(game);
    assert.match((await game.answer(id, solve(prompt))).reason, pattern);
  }
});

test('the web server serves only the page and never leaks files', async t => {
  const { game } = setup();
  const app = createApp(game).listen(0);
  t.after(() => app.close());
  const base = `http://127.0.0.1:${app.address().port}`;
  assert.equal((await fetch(base + '/')).status, 200);
  for (const path of ['/data/lists.js', '/lib/game.js', '/../server.js', '/stackillion.db']) {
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

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { depthOf, keyOf, deepEnough, createVetter, BACKOFF_MS, SET_ASIDE_MS } from '../lib/depth.js';
import { createBudget, DAILY_CAP, VET_CAP } from '../lib/limits.js';
import { openDb } from '../lib/game.js';
import { buildPool, pickDay, PRODUCT_LINES } from '../lib/prompts.js';

const names = (...pairs) => pairs.map(([name, tier]) => ({ name, tier }));

test('depth counts only names that both models give, banded by their average tier', () => {
  const a = names(['Python', 1], ['Rust', 3], ['Nim', 5], ['Made Up', 4], ['Go', 2]);
  const b = names(['python', 2], ['Rust', 3], ['Nim', 4], ['Go', 1], ['Other Made Up', 5]);
  assert.deepEqual(depthOf([a, b]), { agreed: 4, easy: 2, mid: 1, rare: 1 });
  assert.deepEqual(depthOf([a]), { agreed: 0, easy: 0, mid: 0, rare: 0 }, 'one list agrees with nothing');
});

test('a prompt is deep enough with 7 agreed names, 2 of them easy and 2 harder', () => {
  assert.equal(deepEnough({ agreed: 7, easy: 2, mid: 3, rare: 2 }), true);
  assert.equal(deepEnough({ agreed: 6, easy: 2, mid: 2, rare: 2 }), false);
  assert.equal(deepEnough({ agreed: 7, easy: 5, mid: 2, rare: 0 }), true, 'mid answers count as harder');
  assert.equal(deepEnough({ agreed: 7, easy: 5, mid: 0, rare: 2 }), true, 'rare answers count as harder');
  assert.equal(deepEnough({ agreed: 7, easy: 6, mid: 1, rare: 0 }), false, 'too few harder answers to reach');
  assert.equal(deepEnough({ agreed: 7, easy: 1, mid: 4, rare: 2 }), false, 'too few easy answers');
});

test('the day generator avoids prompts it is told to, but never runs out', () => {
  const pool = buildPool();
  const hardware = new Set(pool.filter(p => p.template === 'hardware').map(p => p.id));
  for (let n = 0; n < 60; n++) {
    const date = new Date(Date.UTC(2027, 0, 1 + n)).toISOString().slice(0, 10);
    assert.ok(pickDay(date, pool, new Set(), hardware).every(p => !hardware.has(p.id)), date);
  }
  const everything = new Set(pool.map(p => p.id));
  assert.equal(pickDay('2027-01-01', pool, new Set(), everything).length, 7);
});

const fakeLlm = (...lists) => ({
  configured: true,
  providers: ['judge', 'gemini'],
  askEach: async () => lists.map((value, i) => ({ value, provider: ['judge', 'gemini'][i], model: `m${i + 1}` })),
});
const deep = Array.from({ length: 14 }, (_, i) => ({ name: `Answer ${i}`, tier: 1 + (i % 5) }));

test('the vetter scores upcoming prompts first and stores the result', async () => {
  const db = openDb(':memory:');
  const pool = buildPool();
  const target = pool.filter(p => p.kind === 'open' && !p.letter && !p.rule).at(-1);
  db.prepare('INSERT INTO days (date, prompts) VALUES (?, ?)').run('2027-01-02', JSON.stringify([target]));
  const budget = createBudget({ db, now: () => Date.parse('2027-01-01T10:00:00Z'), cap: 100 });
  const vetter = createVetter({ db, llm: fakeLlm(deep, deep), budget, pool, now: () => Date.parse('2027-01-01T10:00:00Z') });
  assert.equal(await vetter.vetNext(), 'vetted');
  const row = db.prepare('SELECT * FROM depth WHERE prompt_id = ?').get(target.id);
  assert.ok(row && row.agreed >= 12, 'the upcoming prompt was vetted first');
  assert.equal(budget.used(), 2, 'each provider call is spent from the daily budget');
});

test('the vetter leaves most of a full daily budget to players', async () => {
  const db = openDb(':memory:');
  const budget = createBudget({ db, cap: DAILY_CAP });
  const vetter = createVetter({ db, llm: fakeLlm(deep, deep), budget, pool: buildPool() });
  budget.spend(VET_CAP - 2);
  assert.equal(await vetter.vetNext(), 'vetted');
  assert.equal(await vetter.vetNext(), 'busy');
});

test('the vetter keeps to half a small daily budget and is off without two providers', async () => {
  const db = openDb(':memory:');
  const budget = createBudget({ db, cap: 10 });
  budget.spend(5);
  assert.equal(await createVetter({ db, llm: fakeLlm(deep, deep), budget, pool: buildPool() }).vetNext(), 'busy');
  const oneProvider = { configured: true, providers: ['gemini'], askEach: async () => [] };
  assert.equal(await createVetter({ db, llm: oneProvider, budget: createBudget({ db, cap: 10, now: () => 0 }), pool: buildPool() }).vetNext(), 'off');
});

test('a vetting reply is checked against the prompt\'s letter in code', async () => {
  const db = openDb(':memory:');
  const pool = buildPool();
  const letter = pool.find(p => p.kind === 'open' && p.letter === 'm');
  db.prepare('INSERT INTO days (date, prompts) VALUES (?, ?)').run('2027-01-02', JSON.stringify([letter]));
  const wrongLetter = deep.map(a => ({ ...a, name: `Z ${a.name}` }));
  const vetter = createVetter({ db, llm: fakeLlm(wrongLetter, wrongLetter), budget: createBudget({ db, cap: 100, now: () => Date.parse('2027-01-01T10:00:00Z') }), pool, now: () => Date.parse('2027-01-01T10:00:00Z') });
  await vetter.vetNext();
  assert.equal(db.prepare('SELECT agreed FROM depth WHERE prompt_id = ?').get(letter.id).agreed, 0);
});

test('a vetting run that a provider missed spends only the calls that answered', async () => {
  const db = openDb(':memory:');
  const budget = createBudget({ db, cap: 100 });
  const groqOut = { providers: ['judge', 'gemini'], askEach: async () => [{ value: deep, provider: 'gemini', model: 'm2' }] };
  assert.equal(await createVetter({ db, llm: groqOut, budget, pool: buildPool() }).vetNext(), 'busy');
  assert.equal(budget.used(), 1);
});

test('after a missed run the vetter pauses, moves past the missed prompt, and comes back to it later', async () => {
  const t0 = Date.parse('2027-01-01T10:00:00Z');
  const clock = { now: t0 };
  const now = () => clock.now;
  const db = openDb(':memory:');
  const [missed, next] = buildPool().filter(p => p.kind === 'open' && !p.letter && !p.rule);
  let calls = 0;
  const flaky = { providers: ['judge', 'gemini'], askEach: async () => (++calls === 1 ? [{ value: deep }] : [{ value: deep }, { value: deep }]) };
  const vetter = createVetter({ db, llm: flaky, budget: createBudget({ db, cap: 100, now }), pool: [missed, next], now });
  const scored = () => db.prepare('SELECT prompt_id FROM depth ORDER BY prompt_id').all().map(r => r.prompt_id);

  assert.equal(await vetter.vetNext(), 'busy');
  clock.now = t0 + 60_000;
  assert.equal(await vetter.vetNext(), 'busy');
  assert.equal(calls, 1, 'no call while pausing');
  clock.now = t0 + BACKOFF_MS;
  assert.equal(await vetter.vetNext(), 'vetted');
  assert.deepEqual(scored(), [next.id], 'one bad reply cannot stall the queue');
  clock.now = t0 + SET_ASIDE_MS;
  assert.equal(await vetter.vetNext(), 'vetted');
  assert.deepEqual(scored(), [missed.id, next.id].sort(), 'the missed prompt is scored once it is due again');
});

test('the vetter records which models answered', async () => {
  const db = openDb(':memory:');
  const [prompt] = buildPool().filter(p => p.kind === 'open');
  const vetter = createVetter({ db, llm: fakeLlm(deep, deep), budget: createBudget({ db, cap: 100 }), pool: [prompt] });
  assert.equal(await vetter.vetNext(), 'vetted');
  const row = db.prepare('SELECT models, tries FROM depth WHERE prompt_id = ?').get(prompt.id);
  assert.deepEqual({ ...row }, { models: 'judge/m1,gemini/m2', tries: 1 });
});

test('a depth table without models is dropped once, then kept', () => {
  const dir = mkdtempSync(join(tmpdir(), 'stackillion-depth-'));
  const file = join(dir, 'old.db');
  const old = new DatabaseSync(file);
  old.exec('CREATE TABLE depth (prompt_id TEXT PRIMARY KEY, agreed INTEGER NOT NULL, easy INTEGER NOT NULL, mid INTEGER NOT NULL, rare INTEGER NOT NULL, at INTEGER NOT NULL)');
  old.prepare('INSERT INTO depth VALUES (?, 1, 1, 0, 0, 0)').run('app:has-l');
  old.close();
  let db = openDb(file);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM depth').get().n, 0, 'scores without models are gone');
  db.prepare("INSERT INTO depth (prompt_id, agreed, easy, mid, rare, models, tries, at) VALUES ('app:has-l', 11, 4, 4, 3, 'judge/m1,gemini/m2', 1, 0)").run();
  db.close();
  db = openDb(file);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM depth').get().n, 1, 'scores with models survive a restart');
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('a failing prompt is rescored once after a day, keeping the better score', async () => {
  const t0 = Date.parse('2027-01-01T10:00:00Z');
  const hours = n => t0 + n * 3_600_000;
  const [prompt] = buildPool().filter(p => p.kind === 'open');
  const start = (...lists) => {
    const db = openDb(':memory:');
    db.prepare('INSERT INTO days (date, prompts) VALUES (?, ?)').run('2027-01-02', JSON.stringify([prompt]));
    db.prepare("INSERT INTO depth (prompt_id, agreed, easy, mid, rare, models, tries, at, keyed) VALUES (?, 3, 1, 1, 1, 'judge/old,gemini/old', 1, ?, 1)").run(prompt.id, t0);
    const clock = { now: hours(1) };
    const now = () => clock.now;
    const vetter = createVetter({ db, llm: fakeLlm(...lists), budget: createBudget({ db, cap: 100, now }), pool: [prompt], now });
    const row = () => ({ ...db.prepare('SELECT agreed, models, tries FROM depth WHERE prompt_id = ?').get(prompt.id) });
    return { vetter, clock, row };
  };

  const better = start(deep, deep);
  assert.equal(await better.vetter.vetNext(), 'done', 'not within a day of the first try');
  better.clock.now = hours(25);
  assert.equal(await better.vetter.vetNext(), 'vetted');
  assert.deepEqual(better.row(), { agreed: 14, models: 'judge/m1,gemini/m2', tries: 2 });

  const worse = start(deep.slice(0, 1), deep.slice(0, 1));
  worse.clock.now = hours(25);
  assert.equal(await worse.vetter.vetNext(), 'vetted');
  assert.deepEqual(worse.row(), { agreed: 3, models: 'judge/old,gemini/old', tries: 2 }, 'a worse rescore keeps the stored score');
  worse.clock.now = hours(50);
  assert.equal(await worse.vetter.vetNext(), 'done', 'two failures and it stays hidden');
});

test('the vetter tells product prompts to list product lines, other prompts not', async () => {
  const sent = [];
  const llm = { providers: ['judge', 'gemini'], askEach: async messages => { sent.push(messages[0].content); return [{ value: deep }, { value: deep }]; } };
  const pool = buildPool();
  for (const prompt of [pool.find(p => p.template === 'gadget'), pool.find(p => p.template === 'language')]) {
    const db = openDb(':memory:');
    assert.equal(await createVetter({ db, llm, budget: createBudget({ db, cap: 100 }), pool: [prompt] }).vetNext(), 'vetted');
  }
  assert.ok(sent[0].includes(PRODUCT_LINES));
  assert.ok(!sent[1].includes(PRODUCT_LINES));
});

test('keyOf keeps every name once, with the average tier, the spread and how many models named it', () => {
  const key = keyOf([names(['Python', 1], ['Rust', 3], ['rust', 3], ['Nim', 5]), names(['python', 2], ['Rust', 4], ['Zig', 4])]);
  assert.deepEqual(key.sort((a, b) => a.key.localeCompare(b.key)), [
    { key: 'nim', name: 'Nim', tier: 5, models: 1, spread: 0 },
    { key: 'python', name: 'Python', tier: 2, models: 2, spread: 1 },
    { key: 'rust', name: 'Rust', tier: 4, models: 2, spread: 1 },
    { key: 'zig', name: 'Zig', tier: 4, models: 1, spread: 0 },
  ]);
  assert.equal(keyOf([names(['Go', 1]), names(['Go', 4])])[0].spread, 3);
});

test('the vetter stores how far apart the models rated each name', async () => {
  const db = openDb(':memory:');
  const [prompt] = openPrompts();
  onUpcomingDay(db, prompt);
  await vetterFor(db, fakeLlm(names(['Go', 1]), names(['Go', 4])), [prompt]).vetNext();
  assert.equal(db.prepare('SELECT spread FROM answer_key').get().spread, 3);
});

test('an old answer_key table without spread gains the column and keeps its rows', () => {
  const dir = mkdtempSync(join(tmpdir(), 'stackillion-key-'));
  const file = join(dir, 'old.db');
  const old = new DatabaseSync(file);
  old.exec('CREATE TABLE answer_key (prompt_id TEXT, key TEXT, name TEXT NOT NULL, tier INTEGER NOT NULL, models INTEGER NOT NULL, PRIMARY KEY (prompt_id, key))');
  old.prepare("INSERT INTO answer_key VALUES ('app:has-l', 'slack', 'Slack', 2, 2)").run();
  old.close();
  const db = openDb(file);
  assert.deepEqual({ ...db.prepare('SELECT name, spread FROM answer_key').get() }, { name: 'Slack', spread: null });
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const NOW = Date.parse('2027-01-01T10:00:00Z');
const openPrompts = () => buildPool().filter(p => p.kind === 'open' && !p.letter && !p.rule);
const keyCount = (db, prompt) => db.prepare('SELECT COUNT(*) AS n FROM answer_key WHERE prompt_id = ?').get(prompt.id).n;
const keyedOf = (db, prompt) => db.prepare('SELECT keyed FROM depth WHERE prompt_id = ?').get(prompt.id).keyed;
const onUpcomingDay = (db, ...prompts) => db.prepare('INSERT INTO days (date, prompts) VALUES (?, ?)').run('2027-01-02', JSON.stringify(prompts));
const depthRow = (db, prompt, { agreed = 14, keyed = 0 } = {}) => db.prepare("INSERT INTO depth (prompt_id, agreed, easy, mid, rare, models, tries, at, keyed) VALUES (?, ?, 4, 4, 4, 'judge/old,gemini/old', 1, 0, ?)").run(prompt.id, agreed, keyed);
const vetterFor = (db, llm, pool) => createVetter({ db, llm, budget: createBudget({ db, cap: 100, now: () => NOW }), pool, now: () => NOW });

test('the vetter writes the answer key and marks the prompt keyed', async () => {
  const db = openDb(':memory:');
  const pool = buildPool();
  const target = openPrompts().at(-1);
  onUpcomingDay(db, target);
  assert.equal(await vetterFor(db, fakeLlm(deep, deep), pool).vetNext(), 'vetted');
  assert.equal(keyCount(db, target), 14);
  assert.equal(keyedOf(db, target), 1);
});

test('an upcoming prompt vetted before keys existed is vetted again for its key, once', async () => {
  const db = openDb(':memory:');
  const [prompt] = openPrompts();
  onUpcomingDay(db, prompt);
  depthRow(db, prompt);
  const vetter = vetterFor(db, fakeLlm(deep, deep), [prompt]);
  assert.equal(await vetter.vetNext(), 'vetted');
  assert.equal(keyCount(db, prompt), 14);
  assert.equal(await vetter.vetNext(), 'done');

  const empty = openDb(':memory:');
  const letter = buildPool().find(p => p.kind === 'open' && p.letter === 'm');
  onUpcomingDay(empty, letter);
  depthRow(empty, letter);
  const wrongLetter = deep.map(a => ({ ...a, name: `Z ${a.name}` }));
  const nothingFits = vetterFor(empty, fakeLlm(wrongLetter, wrongLetter), [letter]);
  assert.equal(await nothingFits.vetNext(), 'vetted');
  assert.equal(keyCount(empty, letter), 0);
  assert.equal(keyedOf(empty, letter), 1);
  assert.equal(await nothingFits.vetNext(), 'done', 'an empty key does not burn quota again');
});

test('a pool prompt that is not on an upcoming day is not re-vetted just for a key', async () => {
  const db = openDb(':memory:');
  const [prompt] = openPrompts();
  depthRow(db, prompt);
  assert.equal(await vetterFor(db, fakeLlm(deep, deep), [prompt]).vetNext(), 'done');
});

test('a re-vet that keeps the old, better score still fills an empty key, but does not replace a full one', async () => {
  const db = openDb(':memory:');
  const [prompt] = openPrompts();
  onUpcomingDay(db, prompt);
  depthRow(db, prompt, { agreed: 20 });
  const agreed = () => db.prepare('SELECT agreed FROM depth WHERE prompt_id = ?').get(prompt.id).agreed;
  const namesInKey = () => db.prepare('SELECT name FROM answer_key WHERE prompt_id = ? ORDER BY name').all(prompt.id).map(r => r.name);

  const thin = names(['Nim', 5]);
  assert.equal(await vetterFor(db, fakeLlm(thin, thin), [prompt]).vetNext(), 'vetted');
  assert.equal(agreed(), 20);
  assert.deepEqual(namesInKey(), ['Nim']);

  db.prepare('UPDATE depth SET keyed = 0 WHERE prompt_id = ?').run(prompt.id);
  const other = names(['Zig', 4]);
  assert.equal(await vetterFor(db, fakeLlm(other, other), [prompt]).vetNext(), 'vetted');
  assert.deepEqual(namesInKey(), ['Nim']);
});

test('a re-vet for a key does not swap a deep enough score for a failing one with more names', async () => {
  const db = openDb(':memory:');
  const [prompt] = openPrompts();
  onUpcomingDay(db, prompt);
  depthRow(db, prompt);
  const allEasy = Array.from({ length: 20 }, (_, i) => ({ name: `Easy ${i}`, tier: 1 }));
  await vetterFor(db, fakeLlm(allEasy, allEasy), [prompt]).vetNext();
  assert.equal(db.prepare('SELECT agreed FROM depth WHERE prompt_id = ?').get(prompt.id).agreed, 14);
});

test('an old depth table without keyed gains the column and keeps its rows', () => {
  const dir = mkdtempSync(join(tmpdir(), 'stackillion-depth-'));
  const file = join(dir, 'old.db');
  const old = new DatabaseSync(file);
  old.exec('CREATE TABLE depth (prompt_id TEXT PRIMARY KEY, agreed INTEGER NOT NULL, easy INTEGER NOT NULL, mid INTEGER NOT NULL, rare INTEGER NOT NULL, models TEXT NOT NULL, tries INTEGER NOT NULL, at INTEGER NOT NULL)');
  old.prepare("INSERT INTO depth VALUES ('app:has-l', 14, 4, 4, 4, 'judge/m1,gemini/m2', 1, 0)").run();
  old.close();
  const db = openDb(file);
  assert.deepEqual({ ...db.prepare('SELECT agreed, keyed FROM depth').get() }, { agreed: 14, keyed: 0 });
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('a re-vet that keeps the fresh score replaces the existing answer key', async () => {
  const db = openDb(':memory:');
  const [prompt] = openPrompts();
  onUpcomingDay(db, prompt);
  depthRow(db, prompt, { agreed: 3, keyed: 1 });
  db.prepare("INSERT INTO answer_key (prompt_id, key, name, tier, models) VALUES (?, 'oldname', 'Old Name', 3, 2)").run(prompt.id);
  assert.equal(await vetterFor(db, fakeLlm(deep, deep), [prompt]).vetNext(), 'vetted');
  const inKey = db.prepare('SELECT name FROM answer_key WHERE prompt_id = ?').all(prompt.id).map(r => r.name);
  assert.deepEqual(inKey.sort(), deep.map(a => a.name).sort());
});

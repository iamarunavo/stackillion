import test from 'node:test';
import assert from 'node:assert/strict';
import { createJudge } from '../lib/judge.js';
import { createGame, openDb } from '../lib/game.js';
import { answerKey } from '../lib/match.js';
import { LISTED } from '../lib/listed.js';
import { buildPool } from '../lib/prompts.js';

const pool = buildPool();
const promptOf = id => pool.find(p => p.id === id);
const env = { JUDGE_BASE_URL: 'http://j.test/v1', JUDGE_MODEL: 'm', JUDGE_API_KEY: 'secret-key' };

/** A judge whose model always gives `verdict`; `calls` counts the requests it makes. */
function judgeSaying(verdict) {
  const db = openDb(':memory:');
  const calls = [];
  const fetcher = async url => {
    calls.push(url);
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(verdict) } }] }) };
  };
  return { db, calls, judge: createJudge({ db, fetcher, env }) };
}

test('a listed answer is accepted at its set tier without asking a model', async () => {
  const { judge, calls } = judgeSaying({ valid: false });
  assert.deepEqual(await judge(promptOf('app:has-l'), ' lovable '), { valid: true, name: 'Lovable', tier: 3, listed: true });
  assert.deepEqual(await judge(promptOf('ai:without-a'), 'GROK'), { valid: true, name: 'Grok', tier: 2, listed: true });
  assert.equal(calls.length, 0);
});

test('a listed answer wins over a rejection cached earlier', async () => {
  const { judge, db } = judgeSaying({ valid: false });
  db.prepare('INSERT INTO cache (key, value, fetched_at) VALUES (?, ?, 0)').run('judge:app:has-l:lovable', '{"valid":false}');
  assert.equal((await judge(promptOf('app:has-l'), 'lovable')).valid, true);
});

test('another name for a listed answer gets its set tier', async () => {
  const { judge } = judgeSaying({ valid: true, name: 'Grok', tier: 4, joke: true });
  const expected = { valid: true, name: 'Grok', tier: 2, listed: true };
  assert.deepEqual(await judge(promptOf('ai:any'), 'xai chatbot'), expected);
  assert.deepEqual(await judge(promptOf('ai:any'), 'xai chatbot'), expected, 'from the cache too');
});

test('a listed name means nothing special under a topic it is not listed for', async () => {
  const { judge } = judgeSaying({ valid: false });
  assert.deepEqual(await judge(promptOf('git:any'), 'cursor'), { valid: false });
});

test('a prompt with a qualifier still needs the judge to accept a listed answer', async () => {
  const no = judgeSaying({ valid: false });
  assert.deepEqual(await no.judge(promptOf('editor:jetbrains'), 'cursor'), { valid: false });
  const yes = judgeSaying({ valid: true, name: 'Cursor', tier: 5 });
  assert.equal((await yes.judge(promptOf('editor:terminal'), 'cursor')).tier, 3);
});

/** The result of answering `guess`. The key rates Grok and 12 other names tier 5, enough agreed names for the floor to apply. */
async function play(prompt, guess) {
  const { db, judge } = judgeSaying({ valid: true, name: 'Zork', tier: 1 });
  const now = Date.parse('2027-03-01T12:00:00Z');
  db.prepare('INSERT INTO days (date, prompts) VALUES (?, ?)').run('2027-03-01', JSON.stringify([prompt]));
  const key = db.prepare('INSERT INTO answer_key (prompt_id, key, name, tier, models) VALUES (?, ?, ?, 5, 2)');
  for (const name of ['Grok', ...Array.from({ length: 12 }, (_, i) => `Name ${i}`)]) key.run(prompt.id, answerKey(name), name);
  const game = createGame({ db, judge, now: () => now, banned: [] });
  const { id } = game.start();
  game.next(id);
  return game.answer(id, guess);
}

test('the set tier wins over the answer key and its floor', async () => {
  assert.equal((await play(promptOf('ai:any'), 'grok')).points, 30, 'the key says tier 5');
  assert.equal((await play(promptOf('ai:any'), 'zork')).points, 60, 'other answers keep the floor');
});

test('a listed answer still has to meet the spelling rule', async () => {
  assert.equal((await play(promptOf('ai:has-a'), 'grok')).correct, false);
  assert.equal((await play(promptOf('app:words-'), 'lov able')).correct, false, 'extra spaces do not make it two words');
});

test('every listed entry names real topics, a tier from 1 to 5, and one answer once', () => {
  const topics = new Set(pool.filter(p => p.kind === 'open').map(p => p.template));
  for (const { name, tier, topics: of } of LISTED) {
    assert.ok(Number.isInteger(tier) && tier >= 1 && tier <= 5, name);
    assert.ok(of.length && of.every(t => topics.has(t)), name);
  }
  assert.equal(new Set(LISTED.map(e => answerKey(e.name))).size, LISTED.length);
});

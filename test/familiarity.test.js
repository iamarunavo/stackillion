import test from 'node:test';
import assert from 'node:assert/strict';
import { createFamiliarity } from '../lib/familiarity.js';
import { openDb } from '../lib/game.js';
import { answerKey } from '../lib/match.js';
import { buildPool } from '../lib/prompts.js';

const language = { id: 'language:letter-e', template: 'language' };
const web = { id: 'language:web', template: 'language' };

function setup() {
  const db = openDb(':memory:');
  const insert = db.prepare('INSERT INTO answer_key (prompt_id, key, name, tier, models) VALUES (?, ?, ?, ?, ?)');
  const seed = (promptId, name, tier, models) => insert.run(promptId, answerKey(name), name, tier, models);
  return { f: createFamiliarity({ db }), seed };
}

test('the open prompt of a topic sets the tier for its other prompts', () => {
  const { f, seed } = setup();
  seed('language:any', 'Erlang', 4, 2);
  seed('language:letter-e', 'Erlang', 2, 2);
  assert.equal(f.tierFor(language, ['Erlang', 'erlang'], 1), 4);
});

test('without an open prompt, agreed ratings are averaged', () => {
  const { f, seed } = setup();
  seed('language:has-c', 'C#', 1, 2);
  seed('language:web', 'C#', 3, 2);
  assert.equal(f.agreedTier('language', answerKey('C#')), 2);
});

test('a live rating is remembered across the topic', () => {
  const { f } = setup();
  assert.equal(f.tierFor(language, ['Zork', 'zork'], 5), 5);
  assert.equal(f.tierFor(web, ['Zork', 'zork'], 2), 5);
});

test('an agreed rating replaces a remembered one', () => {
  const { f, seed } = setup();
  f.tierFor(language, ['Zork', 'zork'], 5);
  seed('language:web', 'Zork', 3, 2);
  assert.equal(f.tierFor(language, ['Zork', 'zork'], 5), 3);
});

test('topics are kept apart', () => {
  const { f, seed } = setup();
  seed('concept:has-d', 'Dijkstra', 4, 2);
  assert.equal(f.tierFor({ id: 'algorithm:has-d', template: 'algorithm' }, ['Dijkstra', 'dijkstra'], 1), 1);
});

test('an answer nobody rated is not remembered', () => {
  const { f } = setup();
  assert.equal(f.tierFor(language, ['Zork', 'zork'], undefined), undefined);
  assert.equal(f.tierFor(language, ['Zork', 'zork'], 4), 4);
});

test('a one-model rating is averaged with the judge', () => {
  const { f, seed } = setup();
  seed('language:web', 'Zork', 2, 1);
  assert.equal(f.tierFor(language, ['Zork', 'zork'], 4), 3);
});

test('every open prompt id starts with its topic', () => {
  for (const p of buildPool().filter(p => p.kind === 'open')) assert.ok(p.id.startsWith(`${p.template}:`), p.id);
});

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

test('the most common agreed tier in a topic counts on all its prompts', () => {
  const { f, seed } = setup();
  seed('language:any', 'Erlang', 4, 2);
  seed('language:letter-e', 'Erlang', 2, 2);
  assert.equal(f.tierFor(language, ['Erlang', 'erlang'], 1), 2);
  assert.equal(f.tierFor(web, ['Erlang', 'erlang'], 5), 2);
  assert.equal(f.agreedTier('language', answerKey('Erlang')), 2);
});

test('a more common tier from only one model does not lower an agreed one', () => {
  const { f, seed } = setup();
  seed('language:any', 'Erlang', 4, 2);
  seed('language:letter-e', 'Erlang', 1, 1);
  assert.equal(f.agreedTier('language', answerKey('Erlang')), 4);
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

test('an agreed tier is found by the guess, and the judge name comes first', () => {
  const { f, seed } = setup();
  seed('language:web', 'Elixir', 4, 2);
  assert.equal(f.tierFor(language, ['Elixir language', 'Elixir'], 1), 4);
  seed('language:web', 'Erlang', 2, 2);
  assert.equal(f.tierFor(language, ['Erlang', 'Elixir'], 1), 2);
});

test('a remembered tier is found by the guess, and the judge name comes first', () => {
  const { f } = setup();
  f.tierFor(language, ['Zork', 'zork'], 5);
  assert.equal(f.tierFor(language, ['Zork language', 'Zork'], 1), 5);
  f.tierFor(language, ['Quill', 'quill'], 2);
  assert.equal(f.tierFor(language, ['Quill', 'Zork'], 1), 2);
});

test('topics are kept apart', () => {
  const { f, seed } = setup();
  seed('concept:has-d', 'Dijkstra', 4, 2);
  assert.equal(f.tierFor({ id: 'algorithm:has-d', template: 'algorithm' }, ['Dijkstra', 'dijkstra'], 1), 1);
});

test('a remembered tier stays in its topic', () => {
  const { f } = setup();
  const algorithm = { id: 'algorithm:has-d', template: 'algorithm' };
  const concept = { id: 'concept:has-d', template: 'concept' };
  assert.equal(f.tierFor(concept, ['Dijkstra', 'dijkstra'], 4), 4);
  assert.equal(f.tierFor(algorithm, ['Dijkstra', 'dijkstra'], 1), 1);
  assert.equal(f.tierFor(concept, ['Dijkstra', 'dijkstra'], 5), 4);
  assert.equal(f.tierFor(algorithm, ['Dijkstra', 'dijkstra'], 5), 1);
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

test('ratings from one model on several prompts are averaged', () => {
  const { f, seed } = setup();
  seed('language:any', 'Zork', 1, 1);
  seed('language:web', 'Zork', 3, 1);
  assert.equal(f.tierFor(language, ['Zork', 'zork'], undefined), 2);
});

test('an answer the judge did not rate takes an agreed tier from its topic', () => {
  const { f, seed } = setup();
  seed('language:web', 'Zork', 4, 2);
  assert.equal(f.tierFor(language, ['Zork', 'zork'], undefined), 4);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPool, pickDay, followsMix, REPEAT_DAYS } from '../lib/prompts.js';

const TWISTS = 'plain object does not when pick look place pop'.split(' ');
const pool = buildPool();
const dateOf = n => new Date(Date.UTC(2027, 0, 1 + n)).toISOString().slice(0, 10);
const count = (day, test) => day.filter(test).length;
const spelling = p => p.twist === 'spelling';

function year(avoid) {
  const history = [];
  return Array.from({ length: 365 }, (_, n) => {
    const recent = new Set(history.slice(-(REPEAT_DAYS - 1)).flat());
    const day = pickDay(dateOf(n), pool, recent, avoid);
    history.push(day.map(p => p.id));
    return { date: dateOf(n), day, recent };
  });
}

test('every hand-written row is complete and on its own line', () => {
  const lines = readFileSync(new URL('../data/prompts.json', import.meta.url), 'utf8').trim().split(/\r?\n/);
  assert.equal(lines[0], '[');
  assert.equal(lines.at(-1), ']');
  for (const line of lines.slice(1, -1)) {
    const row = JSON.parse(line.trim().replace(/,$/, ''));
    assert.deepEqual(Object.keys(row).sort(), ['casual', 'id', 'text', 'topic', 'twist'], line);
    assert.ok([row.topic, row.id, row.text].every(v => typeof v === 'string' && v), line);
    assert.ok(TWISTS.includes(row.twist), `unknown twist: ${line}`);
    assert.equal(typeof row.casual, 'boolean', line);
    assert.ok(row.text.startsWith('Name '), line);
  }
});

test('ids and texts are unique, and every prompt is tagged', () => {
  assert.equal(new Set(pool.map(p => p.id)).size, pool.length);
  assert.equal(new Set(pool.map(p => p.text)).size, pool.length);
  assert.ok(pool.every(p => [...TWISTS, 'spelling', 'package'].includes(p.twist) && typeof p.casual === 'boolean'));
  const row = pool.find(p => p.id === 'device:usb');
  assert.deepEqual(row, { id: 'device:usb', template: 'device', kind: 'open', text: 'Name a type of device with a USB port', category: [], count: 90, twist: 'object', casual: true, lines: true });
});

test('built-in prompts are tagged by their rule', () => {
  const tags = id => { const { twist, casual } = pool.find(p => p.id === id); return [twist, casual]; };
  assert.deepEqual(tags('app:any'), ['plain', true]);
  assert.deepEqual(tags('app:letter-a'), ['spelling', false]);
  assert.deepEqual(tags('gadget:home'), ['does', true]);
  assert.deepEqual(tags('language:web'), ['does', false]);
  assert.deepEqual(tags('package:npm-testing'), ['package', false]);
  assert.deepEqual(tags('package:npm-letter-a'), ['spelling', false]);
});

test('a year of days follows the mix with no repeats', () => {
  const days = year();
  for (const { date, day, recent } of days) {
    assert.ok(followsMix(day), date);
    assert.ok(day.every(p => !recent.has(p.id)), date);
    assert.deepEqual(day.map(p => p.count), day.map(p => p.count).sort((a, b) => b - a), date);
  }
  const withSpelling = count(days, ({ day }) => day.some(spelling));
  assert.ok(withSpelling >= 146 && withSpelling <= 219, `${withSpelling} spelling days`);
});

test('many failed prompts still leave seven topics and one spelling prompt at most', () => {
  let state = 1;
  const coin = () => (state = (state * 48271) % 2147483647) % 4 === 0;
  const avoid = new Set(pool.filter(coin).map(p => p.id));
  for (const { date, day, recent } of year(avoid)) {
    assert.equal(new Set(day.map(p => p.template)).size, 7, date);
    assert.ok(count(day, spelling) <= 1, date);
    assert.ok(day.every(p => !recent.has(p.id)), date);
  }
});

test('a failed prompt is not picked while good ones can fill the day', () => {
  let state = 7;
  const coin = () => (state = (state * 48271) % 2147483647) % 100 < 15;
  const avoid = new Set(pool.filter(coin).map(p => p.id));
  for (const { date, day } of year(avoid)) assert.equal(count(day, p => avoid.has(p.id)), 0, date);
});

test('avoiding everything still fills a day without relaxing the spelling cap', () => {
  const day = pickDay(dateOf(0), pool, new Set(), new Set(pool.map(p => p.id)));
  assert.equal(new Set(day.map(p => p.template)).size, 7);
  assert.ok(count(day, spelling) <= 1);
});

test('kept prompts stay and count towards the mix', () => {
  for (let n = 0; n < 60; n++) {
    const first = pickDay(dateOf(n), pool, new Set());
    const keep = first.slice(0, 5);
    const day = pickDay(dateOf(n + 400), pool, new Set(first.map(p => p.id)), new Set(), keep);
    assert.equal(day.length, 7);
    assert.equal(count(day, p => keep.some(k => k.id === p.id)), 5, dateOf(n));
    assert.ok(followsMix(day), dateOf(n));
  }
});

test('stored prompts without tags, or gone from the pool, can be kept', () => {
  const stored = id => { const { twist, casual, ...rest } = pool.find(p => p.id === id); return rest; };
  const gone = { id: 'gone:any', template: 'gone', kind: 'open', text: 'Name a gone thing', category: [], count: 100 };
  const keep = [stored('app:letter-a'), stored('package:npm-testing'), gone];
  const day = pickDay(dateOf(0), pool, new Set(), new Set(), keep);
  assert.equal(day.length, 7);
  assert.ok(keep.every(k => day.some(p => p.id === k.id && p.text === k.text && p.twist && typeof p.casual === 'boolean')));
  assert.ok(followsMix(day));
  assert.ok(followsMix(day.map(({ twist, casual, ...p }) => keep.some(k => k.id === p.id) ? p : { ...p, twist, casual })));
});

test('a kept day that cannot reach two casual prompts still honours the avoided ones', () => {
  const keep = pickDay(dateOf(0), pool, new Set()).filter(p => !p.casual);
  const fill = pool.filter(p => !p.casual && p.twist === 'plain' && !keep.some(k => k.template === p.template));
  while (keep.length < 6) keep.push(fill.find(p => !keep.some(k => k.template === p.template)));
  const avoid = new Set(pool.filter(p => p.template !== 'device').map(p => p.id));
  const day = pickDay(dateOf(1), pool, new Set(), avoid, keep);
  assert.deepEqual(day.filter(p => !keep.includes(p) && !keep.some(k => k.id === p.id)).map(p => p.template), ['device']);
});

test('followsMix rejects each broken rule', () => {
  const make = (changes = {}) => Array.from({ length: 7 }, (_, i) => ({ id: `t${i}:x`, template: `t${i}`, twist: TWISTS[i], casual: i < 2, ...changes[i] }));
  assert.ok(followsMix(make()));
  assert.ok(!followsMix(make().slice(1)), 'six prompts');
  assert.ok(!followsMix(make({ 1: { template: 't0' } })), 'topic twice');
  assert.ok(!followsMix(make({ 0: { twist: 'spelling' }, 1: { twist: 'spelling' } })));
  assert.ok(!followsMix(make({ 0: { twist: 'package' }, 1: { twist: 'package' } })));
  assert.ok(!followsMix(make({ 0: { twist: 'pop' }, 1: { twist: 'pop' }, 2: { twist: 'pop' } })));
  assert.ok(!followsMix(make({ 1: { casual: false } })));
});

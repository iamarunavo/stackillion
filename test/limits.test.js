import test from 'node:test';
import assert from 'node:assert/strict';
import { createLimiter, createBudget } from '../lib/limits.js';
import { createGame, openDb } from '../lib/game.js';
import { createApp } from '../server.js';

test('the limiter allows up to the limit, then refuses until the window passes', () => {
  let t = 0;
  const limiter = createLimiter({ now: () => t });
  for (let i = 0; i < 3; i++) assert.equal(limiter.allow('a', 3, 1000), true);
  assert.equal(limiter.allow('a', 3, 1000), false);
  assert.equal(limiter.allow('b', 3, 1000), true, 'other keys are separate');
  t = 1000;
  assert.equal(limiter.allow('a', 3, 1000), true, 'free again after the window');
});

test('the daily budget counts per New York day and survives a restart', () => {
  const db = openDb(':memory:');
  let t = Date.parse('2027-01-01T10:00:00Z');
  const budget = createBudget({ db, now: () => t, cap: 3 });
  budget.spend();
  budget.spend(2);
  assert.deepEqual([budget.used(), budget.cap], [3, 3]);
  assert.equal(createBudget({ db, now: () => t, cap: 3 }).used(), 3);
  t = Date.parse('2027-01-02T04:59:59Z');
  assert.equal(budget.used(), 3, 'midnight UTC does not reset it');
  t = Date.parse('2027-01-02T05:00:00Z');
  assert.equal(budget.used(), 0, 'a new day starts at zero');
});

async function server(env = {}) {
  const game = createGame({ db: openDb(':memory:'), fetcher: async () => ({ ok: false, status: 500, json: async () => ({}) }), judge: async () => ({ valid: false }) });
  const app = createApp(game, { env, limiter: createLimiter() }).listen(0);
  const base = `http://127.0.0.1:${app.address().port}`;
  const post = (path, body, headers = {}) => fetch(base + path, { method: 'POST', body: JSON.stringify(body ?? {}), headers });
  return { app, post };
}

test('the 21st answer in a minute from one address is refused with a reason', async t => {
  const { app, post } = await server();
  t.after(() => app.close());
  const { id } = await (await post('/api/start')).json();
  await post('/api/next', { id });
  for (let i = 0; i < 20; i++) assert.equal((await post('/api/answer', { id, guess: `zz ${i}` })).status, 200);
  const res = await post('/api/answer', { id, guess: 'zz late' });
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { error: 'slow down', reason: 'Slow down a little and try again.' });
  assert.equal((await post('/api/answer', { id, guess: 'zz' }, { 'x-forwarded-for': '10.0.0.9' })).status, 429, 'the header is ignored without TRUST_PROXY');
});

test('behind a trusted proxy each forwarded address has its own limit', async t => {
  const { app, post } = await server({ TRUST_PROXY: '1' });
  t.after(() => app.close());
  for (let i = 0; i < 10; i++) assert.equal((await post('/api/start', {}, { 'x-forwarded-for': '10.0.0.1' })).status, 200);
  assert.equal((await post('/api/start', {}, { 'x-forwarded-for': '10.0.0.1, 172.16.0.1' })).status, 429);
  assert.equal((await post('/api/start', {}, { 'x-forwarded-for': '10.0.0.2' })).status, 200);
});

test('on Fly each Fly-Client-IP has its own limit, whatever X-Forwarded-For says', async t => {
  const { app, post } = await server({ TRUST_PROXY: 'fly' });
  t.after(() => app.close());
  for (let i = 0; i < 10; i++) assert.equal((await post('/api/start', {}, { 'fly-client-ip': '203.0.113.1', 'x-forwarded-for': `198.51.100.${i}` })).status, 200);
  assert.equal((await post('/api/start', {}, { 'fly-client-ip': '203.0.113.1', 'x-forwarded-for': '198.51.100.99' })).status, 429);
  assert.equal((await post('/api/start', {}, { 'fly-client-ip': '203.0.113.2' })).status, 200);
});

test('Fly-Client-IP is ignored unless TRUST_PROXY is fly', async t => {
  const { app, post } = await server();
  t.after(() => app.close());
  for (let i = 0; i < 10; i++) assert.equal((await post('/api/start', {}, { 'fly-client-ip': `203.0.113.${i}` })).status, 200);
  assert.equal((await post('/api/start', {}, { 'fly-client-ip': '203.0.113.99' })).status, 429);
});

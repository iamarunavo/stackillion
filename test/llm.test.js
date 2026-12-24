import test from 'node:test';
import assert from 'node:assert/strict';
import { createLlm, providersFrom } from '../lib/llm.js';

const env = { JUDGE_BASE_URL: 'http://groq.test/v1/', JUDGE_API_KEY: 'groq-key', JUDGE_MODEL: 'g1, g2', GEMINI_API_KEY: 'gem-key', GEMINI_MODEL: 'm1,m2' };
const messages = [{ role: 'user', content: 'hi' }];
const reply = text => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: text } }] }) });
const status = code => ({ ok: false, status: code, json: async () => ({}) });

/** A fake network. `handler(host, model)` returns a response. Records every call. */
function network(handler) {
  const calls = [];
  const fetcher = async (url, options) => {
    const host = new URL(url).host, model = JSON.parse(options.body).model;
    calls.push({ host, model, options });
    return handler(host, model);
  };
  return { calls, fetcher };
}

test('providers come in order: the judge endpoint, then Gemini', () => {
  const providers = providersFrom(env);
  assert.deepEqual(providers.map(p => p.name), ['judge', 'gemini']);
  assert.deepEqual(providers[0].models, ['g1', 'g2']);
  assert.match(providers[1].base, /^https:\/\/generativelanguage\.googleapis\.com\//);
  assert.ok(providersFrom({ GEMINI_API_KEY: 'k' })[0].models.length >= 1, 'Gemini has default models');
  assert.deepEqual(providersFrom({}), []);
  assert.deepEqual(createLlm({ env }).providers, ['judge', 'gemini']);
});

test('a rate-limited provider hands over to Gemini', async () => {
  const net = network(host => host === 'groq.test' ? status(429) : reply('ok'));
  const r = await createLlm({ fetcher: net.fetcher, env }).ask(messages);
  assert.deepEqual(r, { value: 'ok', provider: 'gemini', model: 'm1' });
  assert.deepEqual(net.calls.map(c => c.model), ['g1', 'g2', 'm1']);
});

test('a retired model hands over to the next model', async () => {
  const net = network((_host, model) => model === 'm1' ? status(404) : reply('ok'));
  const r = await createLlm({ fetcher: net.fetcher, env: { GEMINI_API_KEY: 'gem-key', GEMINI_MODEL: 'm1,m2' } }).ask(messages);
  assert.equal(r.model, 'm2');
});

test('a reply the caller cannot use moves on to the next model', async () => {
  const net = network((_host, model) => reply(model === 'g1' ? 'bad' : 'good'));
  const r = await createLlm({ fetcher: net.fetcher, env }).ask(messages, text => text === 'good' ? text.toUpperCase() : null);
  assert.deepEqual(r, { value: 'GOOD', provider: 'judge', model: 'g2' });
});

test('each key goes only to its own host', async () => {
  const net = network(() => status(500));
  assert.equal(await createLlm({ fetcher: net.fetcher, env }).ask(messages), null);
  assert.equal(net.calls.length, 4);
  for (const { host, options } of net.calls) {
    const [mine, other] = host === 'groq.test' ? ['groq-key', 'gem-key'] : ['gem-key', 'groq-key'];
    assert.equal(options.headers.authorization, `Bearer ${mine}`);
    assert.ok(!JSON.stringify(options).includes(other), `${host} must not see the other key`);
  }
});

test('askEach gets one answer from each provider', async () => {
  const net = network((host, model) => model === 'g1' ? status(429) : reply(host));
  const answers = await createLlm({ fetcher: net.fetcher, env }).askEach(messages);
  assert.deepEqual(answers.map(a => [a.provider, a.model]), [['judge', 'g2'], ['gemini', 'm1']]);
});

test('with no keys nothing is configured and nothing is sent', async () => {
  const net = network(() => reply('ok'));
  const llm = createLlm({ fetcher: net.fetcher, env: {} });
  assert.equal(llm.configured, false);
  assert.equal(await llm.ask(messages), null);
  assert.deepEqual(await llm.askEach(messages), []);
  assert.equal(net.calls.length, 0);
});

// Chat models from one or more OpenAI-compatible providers, asked in order until one gives a usable reply.
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/openai';
// Google retires model names often; a retired one answers 404 and the next is tried.
const GEMINI_MODELS = 'gemini-3.5-flash-lite,gemini-3.1-flash-lite';

const names = s => (s ?? '').split(',').map(m => m.trim()).filter(Boolean);

/** The configured providers, in the order they are asked: the JUDGE_* endpoint, then Gemini. */
export function providersFrom(env) {
  const out = [];
  if (env.JUDGE_BASE_URL && env.JUDGE_API_KEY && names(env.JUDGE_MODEL).length) {
    out.push({ name: 'judge', base: env.JUDGE_BASE_URL.replace(/\/$/, ''), key: env.JUDGE_API_KEY, models: names(env.JUDGE_MODEL) });
  }
  if (env.GEMINI_API_KEY) {
    out.push({ name: 'gemini', base: GEMINI_BASE, key: env.GEMINI_API_KEY, models: names(env.GEMINI_MODEL || GEMINI_MODELS) });
  }
  return out;
}

/**
 * `ask(messages, parse)` resolves `{ value, provider, model }` from the first model whose reply `parse` accepts
 * (returns non-null), or null. `askEach` does the same once per provider and returns every answer it got.
 */
export function createLlm({ fetcher = fetch, env = process.env, timeoutMs = 3000 } = {}) {
  const providers = providersFrom(env);

  async function call(provider, model, messages) {
    try {
      const res = await fetcher(`${provider.base}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${provider.key}`, 'user-agent': 'stackillion/0.1' },
        body: JSON.stringify({ model, temperature: 0, messages }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return null;
      const text = (await res.json())?.choices?.[0]?.message?.content;
      return typeof text === 'string' ? text : null;
    } catch {
      return null;
    }
  }

  async function firstOf(provider, messages, parse) {
    for (const model of provider.models) {
      const text = await call(provider, model, messages);
      const value = text == null ? null : parse(text);
      if (value != null) return { value, provider: provider.name, model };
    }
    return null;
  }

  return {
    configured: providers.length > 0,
    providers: providers.map(p => p.name),
    async ask(messages, parse = text => text) {
      for (const provider of providers) {
        const answer = await firstOf(provider, messages, parse);
        if (answer) return answer;
      }
      return null;
    },
    async askEach(messages, parse = text => text) {
      return (await Promise.all(providers.map(p => firstOf(p, messages, parse)))).filter(Boolean);
    },
  };
}

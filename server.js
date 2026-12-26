import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { brotliCompress, gzip } from 'node:zlib';
import { createGame, openDb } from './lib/game.js';
import { createLimiter, createBudget, DAILY_CAP } from './lib/limits.js';
import { createLlm } from './lib/llm.js';
import { createVetter } from './lib/depth.js';
import { buildPool } from './lib/prompts.js';
import { restorePending } from './lib/restore.js';

// Only these files are ever served.
const FILES = {
  '/': ['public/index.html', 'text/html'],
  '/about.html': ['public/about.html', 'text/html'],
  '/app.js': ['public/app.js', 'text/javascript'],
  '/favicon.svg': ['public/favicon.svg', 'image/svg+xml'],
  '/stats.js': ['public/stats.js', 'text/javascript'],
  '/day.js': ['public/day.js', 'text/javascript'],
  '/duck.js': ['public/duck.js', 'text/javascript'],
  '/rise.js': ['public/rise.js', 'text/javascript'],
  '/motion.js': ['public/motion.js', 'text/javascript'],
  '/scene.js': ['public/scene.js', 'text/javascript'],
  '/sound.js': ['public/sound.js', 'text/javascript'],
};

const ENCODERS = { br: promisify(brotliCompress), gzip: promisify(gzip) }; // best first
const packed = new Map(); // "encoding etag" -> compressed body, so each version of a file is compressed once

/** The best encoding the browser accepts, or undefined to send the file as it is. */
function encodingFor(header = '') {
  const refused = /;\s*q=0(\.0*)?\s*$/;
  const accepted = header.split(',').filter(part => !refused.test(part)).map(part => part.split(';')[0].trim().toLowerCase());
  return Object.keys(ENCODERS).find(name => accepted.includes(name));
}

/** Sends a page file. The browser keeps it but asks every time, so a deploy shows at once and an unchanged file costs a 304. */
async function sendFile(req, res, [file, type]) {
  const raw = await readFile(new URL(file, import.meta.url));
  const etag = `W/"${createHash('sha256').update(raw).digest('base64url').slice(0, 22)}"`; // weak: every encoding shares it
  const headers = { etag, 'cache-control': 'no-cache', vary: 'accept-encoding', 'x-content-type-options': 'nosniff' };
  if (req.headers['if-none-match']?.split(',').some(tag => tag.trim() === etag)) return res.writeHead(304, headers).end();
  headers['content-type'] = `${type}; charset=utf-8`;
  const encoding = encodingFor(req.headers['accept-encoding']);
  if (!encoding) return res.writeHead(200, headers).end(raw);
  const key = `${encoding} ${etag}`;
  if (!packed.has(key)) packed.set(key, await ENCODERS[encoding](raw));
  res.writeHead(200, { ...headers, 'content-encoding': encoding }).end(packed.get(key));
}

const MINUTE = 60_000, DAY = 86_400_000;
// Per visitor address: [counter, requests, window]. Routes not listed share OTHER_LIMIT.
const LIMITS = {
  '/api/start': [['start', 10, MINUTE]],
  '/api/answer': [['answer', 20, MINUTE], ['answer-day', 300, DAY]],
};
const OTHER_LIMIT = [['api', 120, MINUTE]];
const SLOW_DOWN = { error: 'slow down', reason: 'Slow down a little and try again.' };

/** Swaps weak prompts out of future days. It never throws: the game can run on the days it has. */
function repair(game) {
  try {
    const swapped = game.repairDays();
    if (swapped) console.log(`Swapped ${swapped} weak prompt(s) out of future days.`);
  } catch (error) {
    console.error('day repair failed:', error.message);
  }
}

/** One vetting step, then a repair if it scored a prompt. It never rejects, so one failure can't end the timer's work. */
export async function vetAndRepair(vetter, game) {
  try {
    if (await vetter.vetNext() === 'vetted') repair(game);
  } catch (error) {
    console.error('vetting failed:', error.message);
  }
}

export function createApp(game, { env = process.env, limiter = createLimiter() } = {}) {
  // Behind a proxy every request comes from the proxy, so its header names the visitor; trust it only when told to.
  const proxyHeader = { '1': 'x-forwarded-for', fly: 'fly-client-ip' };
  const address = req => (Object.hasOwn(proxyHeader, env.TRUST_PROXY) && req.headers[proxyHeader[env.TRUST_PROXY]]?.split(',')[0].trim()) || req.socket.remoteAddress;
  return createServer(async (req, res) => {
    const send = (status, type, body) => {
      res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.end(body);
    };
    const json = (status, value) => send(status, 'application/json', JSON.stringify(value));
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      if (req.method === 'GET' && Object.hasOwn(FILES, path)) return await sendFile(req, res, FILES[path]);
      if (req.method !== 'POST' || !path.startsWith('/api/')) return json(404, { error: 'not found' });
      const who = address(req);
      if (!(LIMITS[path] ?? OTHER_LIMIT).every(([name, limit, windowMs]) => limiter.allow(`${name}:${who}`, limit, windowMs))) return json(429, SLOW_DOWN);

      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 2000) return json(413, { error: 'too large' });
      }
      let body;
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        return json(400, { error: 'bad request' });
      }
      const action = {
        '/api/start': () => game.start(typeof body?.player === 'string' && body.player.length <= 64 ? body.player : undefined),
        '/api/next': () => game.next(body?.id),
        '/api/answer': () => game.answer(body?.id, body?.guess),
        '/api/skip': () => game.skip(body?.id),
      }[path];
      if (!action) return json(404, { error: 'not found' });
      const result = await action();
      return json(result.error ? 409 : 200, result);
    } catch (error) {
      console.error(error);
      return json(500, { error: 'something went wrong' });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dbPath = process.env.DB_PATH || 'stackillion.db';
  restorePending(dbPath);
  const db = openDb(dbPath);
  const game = createGame({ db });
  repair(game); // a prompt banned in this release must go from days already picked
  const port = Number(process.env.PORT) || 3000;
  createApp(game).listen(port, () => console.log(`Stackillion on http://localhost:${port}`));
  const llm = createLlm({ env: process.env, timeoutMs: 30_000 });
  if (llm.providers.length >= 2 && process.env.VET !== '0') {
    // Shares the judge's daily counter, which lives in the database.
    const budget = createBudget({ db, cap: Number(process.env.JUDGE_DAILY_CAP) || DAILY_CAP });
    const vetter = createVetter({ db, llm, budget, pool: buildPool() });
    setInterval(() => vetAndRepair(vetter, game), 60_000).unref();
  }
}

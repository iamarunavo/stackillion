import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { createGame, openDb } from '../lib/game.js';
import { dayAt } from '../public/day.js';
import { createApp } from '../server.js';

const serverFile = fileURLToPath(new URL('../server.js', import.meta.url));
const slow = { timeout: 20_000 };

// Not the default name, so a server that ignored DB_PATH would leave this file missing.
const dbIn = dir => join(dir, 'live.db');
const freshDir = () => mkdtempSync(join(tmpdir(), 'stackillion-server-'));

/** A port nothing listens on. The server reads PORT=0 as unset and would take 3000. */
async function freePort() {
  const probe = createServer().listen(0);
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  return port;
}

/** Runs server.js as its own process, from `dir` so the repo's stackillion.db is out of reach. */
async function startServer(t, dir) {
  const port = await freePort();
  const env = { ...process.env, PORT: String(port), DB_PATH: dbIn(dir), VET: '0', JUDGE_API_KEY: '', GEMINI_API_KEY: '' };
  const child = spawn(process.execPath, [serverFile], { cwd: dir, env });
  const exited = once(child, 'exit');
  const stop = () => {
    child.kill();
    return exited;
  };
  t.after(stop);
  let stdout = '', stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { stderr += chunk; });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', chunk => {
      stdout += chunk;
      if (stdout.includes(`Stackillion on http://localhost:${port}`)) resolve();
    });
    child.on('exit', () => reject(new Error(`server.js stopped before it listened:\n${stdout}${stderr}`)));
  });
  const base = `http://127.0.0.1:${port}`;
  return {
    get: path => fetch(base + path),
    post: (path, body = {}) => fetch(base + path, { method: 'POST', body: JSON.stringify(body) }),
    output: () => stdout,
    stop,
  };
}

function writeMarker(file, value) {
  const db = openDb(file);
  db.prepare("INSERT INTO cache (key, value, fetched_at) VALUES ('test-marker', ?, 0)").run(value);
  db.close();
}

function readRow(file, sql) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return db.prepare(sql).get();
  } finally {
    db.close();
  }
}

const readMarker = file => readRow(file, "SELECT value FROM cache WHERE key = 'test-marker'")?.value;

test('the server listens on PORT and keeps its data at DB_PATH', slow, async t => {
  const dir = freshDir();
  const server = await startServer(t, dir);
  assert.equal((await server.get('/')).status, 200);
  const started = await server.post('/api/start');
  assert.equal(started.status, 200);
  assert.equal(typeof (await started.json()).id, 'string');
  await server.stop();
  assert.ok(existsSync(dbIn(dir)), 'the database is at DB_PATH');
  assert.equal(readRow(dbIn(dir), 'SELECT COUNT(*) AS n FROM sessions').n, 1);
});

test('a round carries on after the server process restarts', slow, async t => {
  const dir = freshDir();
  const first = await startServer(t, dir);
  const { id } = await (await first.post('/api/start')).json();
  const shown = await (await first.post('/api/next', { id })).json();
  await first.stop();
  const second = await startServer(t, dir);
  const again = await second.post('/api/next', { id });
  assert.equal(again.status, 200);
  assert.equal((await again.json()).text, shown.text);
});

test('a prompt that failed the depth check leaves the upcoming days when the server starts', slow, async t => {
  const dir = freshDir();
  const db = openDb(dbIn(dir));
  const tomorrow = dayAt(Date.now() + 86_400_000);
  createGame({ db }).dayPrompts(tomorrow);
  const promptsOf = from => JSON.parse(from.prepare('SELECT prompts FROM days WHERE date = ?').get(tomorrow).prompts).map(p => p.id);
  const [weak, ...others] = promptsOf(db);
  db.prepare("INSERT INTO depth (prompt_id, agreed, easy, mid, rare, models, tries, at) VALUES (?, 1, 1, 0, 0, 'a,b', 1, 0)").run(weak);
  db.close();
  const server = await startServer(t, dir);
  await server.stop();
  const after = new DatabaseSync(dbIn(dir), { readOnly: true });
  const ids = promptsOf(after);
  after.close();
  assert.ok(!ids.includes(weak));
  assert.ok(others.every(id => ids.includes(id)));
});

test('a .restore file replaces the database at start, and the old file keeps its journal', slow, async t => {
  const dir = freshDir();
  const db = dbIn(dir);
  writeMarker(db, 'old');
  writeFileSync(`${db}-journal`, 'junk');
  writeMarker(`${db}.restore`, 'restored');
  const server = await startServer(t, dir);
  assert.ok(server.output().includes(`Restored the database from ${db}.restore.`), server.output());
  await server.stop();
  assert.equal(readMarker(db), 'restored');
  assert.ok(existsSync(`${db}.before-restore`), 'the old database is kept');
  assert.ok(existsSync(`${db}.before-restore-journal`), 'the old journal is kept beside it');
  assert.ok(!existsSync(`${db}.restore`));
  assert.ok(!existsSync(`${db}-journal`));
});

const unusableUploads = {
  'not a sound database': file => writeFileSync(file, 'not a database'),
  'empty': file => writeFileSync(file, ''),
  'a database with no tables': file => {
    const db = new DatabaseSync(file);
    db.exec('PRAGMA user_version = 1');
    db.close();
  },
};

for (const [kind, writeUpload] of Object.entries(unusableUploads)) {
  test(`a .restore file that is ${kind} is set aside`, slow, async t => {
    const dir = freshDir();
    const db = dbIn(dir);
    writeMarker(db, 'old');
    writeUpload(`${db}.restore`);
    const server = await startServer(t, dir);
    assert.ok(server.output().includes(`Rejected ${db}.restore: `), server.output());
    await server.stop();
    assert.equal(readMarker(db), 'old');
    assert.ok(existsSync(`${db}.restore-rejected`), 'the upload is set aside');
    assert.ok(!existsSync(`${db}.restore`));
  });
}

/** A plain GET that shows the raw bytes: fetch() would undo the compression. */
const get = (port, path, headers = {}) => new Promise((resolve, reject) => {
  request({ port, path, headers }, res => {
    const chunks = [];
    res.on('data', chunk => chunks.push(chunk));
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
  }).on('error', reject).end();
});

async function withApp(run) {
  const app = createApp({ next: () => ({ done: true }) }).listen(0);
  await once(app, 'listening');
  try { await run(app.address().port); } finally { app.close(); }
}

test('page files are compressed for browsers that accept it, and plain for the rest', () => withApp(async port => {
  const plain = await get(port, '/app.js');
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.equal(plain.headers.vary, 'accept-encoding');
  assert.match(plain.headers['content-type'], /^text\/javascript/);
  const unpack = { br: brotliDecompressSync, gzip: gunzipSync };
  for (const [accept, encoding] of [['gzip, deflate, br, zstd', 'br'], ['gzip', 'gzip'], ['br;q=0, gzip;q=0.5', 'gzip']]) {
    const res = await get(port, '/app.js', { 'accept-encoding': accept });
    assert.equal(res.headers['content-encoding'], encoding, accept);
    assert.ok(res.body.length < plain.body.length / 2, `${encoding} should at least halve the file`);
    assert.deepEqual(unpack[encoding](res.body), plain.body);
  }
  for (const accept of ['identity', 'deflate', 'gzip;q=0']) assert.equal((await get(port, '/app.js', { 'accept-encoding': accept })).headers['content-encoding'], undefined, accept);
}));

test('an unchanged page file costs a 304, and the browser always asks first', () => withApp(async port => {
  const first = await get(port, '/', { 'accept-encoding': 'br' });
  assert.equal(first.headers['cache-control'], 'no-cache');
  const again = await get(port, '/', { 'accept-encoding': 'br', 'if-none-match': first.headers.etag });
  assert.equal(again.status, 304);
  assert.equal(again.body.length, 0);
  assert.equal(again.headers.etag, first.headers.etag);
  assert.equal((await get(port, '/', { 'if-none-match': 'W/"other"' })).status, 200);
  assert.notEqual((await get(port, '/app.js')).headers.etag, first.headers.etag);
}));

test('API replies are never stored, and only listed files are served', () => withApp(async port => {
  const res = await fetch(`http://localhost:${port}/api/next`, { method: 'POST', body: '{}' });
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('etag'), null);
  for (const path of ['/server.js', '/../server.js', '/public/app.js', '/constructor']) assert.equal((await get(port, path)).status, 404, path);
}));

test('the page preloads every module the game imports, so they do not load one after another', () => {
  const read = name => readFileSync(new URL(`../public/${name}`, import.meta.url), 'utf8');
  const preloaded = [...read('index.html').matchAll(/<link rel="modulepreload" href="\/([^"]+)">/g)].map(m => m[1]);
  const needed = new Set(['app.js']);
  for (const file of needed) for (const [, name] of read(file).matchAll(/^import .* from '\.\/([^']+)';$/gm)) needed.add(name);
  assert.deepEqual(preloaded.sort(), [...needed].sort());
});

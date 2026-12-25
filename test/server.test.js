import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { openDb } from '../lib/game.js';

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

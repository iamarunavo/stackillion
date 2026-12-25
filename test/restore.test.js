import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { restorePending } from '../lib/restore.js';

const database = file => { const db = new DatabaseSync(file); db.exec('CREATE TABLE t (x)'); db.close(); };

test('a second restore leaves no stale journal beside the old database', t => {
  const dir = mkdtempSync(join(tmpdir(), 'restore-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = join(dir, 'live.db');
  database(db);
  writeFileSync(`${db}-journal`, 'the first database journal');
  database(`${db}.restore`);
  assert.equal(restorePending(db, () => {}), 'restored');
  assert.ok(existsSync(`${db}.before-restore-journal`), 'the first restore moves the journal along');

  database(`${db}.restore`);
  assert.equal(restorePending(db, () => {}), 'restored');
  assert.ok(!existsSync(`${db}.before-restore-journal`), "the first database's journal sits beside the second one's backup");
});

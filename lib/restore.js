// A database file uploaded next to the live one replaces it at the next start, when nothing has it open.
import { existsSync, renameSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

/** Why `file` can't be restored, or null when its quick check is exactly 'ok' and it holds a table. */
function unsound(file) {
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const rows = db.prepare('PRAGMA quick_check').all();
    if (rows.length !== 1 || rows[0].quick_check !== 'ok') return rows.map(row => row.quick_check).join('; ');
    // An empty file passes the quick check, as an empty database.
    const { tables } = db.prepare("SELECT COUNT(*) AS tables FROM sqlite_schema WHERE type = 'table'").get();
    return tables ? null : 'it holds no tables';
  } catch (error) {
    return error.message;
  } finally {
    db?.close();
  }
}

/**
 * Swaps `<path>.restore` in for the database at `path` if it is sound and holds a table, keeping the old file as
 * `<path>.before-restore`. Any other upload is renamed `<path>.restore-rejected`. Returns 'none', 'restored' or 'rejected'.
 */
export function restorePending(path, log = console.log) {
  const upload = `${path}.restore`;
  if (!existsSync(upload)) return 'none';
  const reason = unsound(upload);
  if (reason !== null) {
    renameSync(upload, `${path}.restore-rejected`);
    log(`Rejected ${upload}: ${reason}`);
    return 'rejected';
  }
  // SQLite finds a journal by its database's file name, so the old file takes its journal along. A journal left by
  // an earlier restore belongs to the backup being replaced, and SQLite would replay it into the new one.
  rmSync(`${path}.before-restore-journal`, { force: true });
  if (existsSync(`${path}-journal`)) renameSync(`${path}-journal`, `${path}.before-restore-journal`);
  if (existsSync(path)) renameSync(path, `${path}.before-restore`);
  renameSync(upload, path);
  log(`Restored the database from ${upload}.`);
  return 'restored';
}

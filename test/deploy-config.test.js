import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const lines = name => readFileSync(join(root, name), 'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));

// Reads only section headers and key = value lines. flyctl may rewrite fly.toml with single quotes, so both quote styles are stripped.
function readFlyToml() {
  const config = {};
  let section = config;
  for (const line of lines('fly.toml')) {
    const header = line.match(/^\[{1,2}([\w.]+)\]{1,2}$/);
    if (header) { section = config[header[1]] ??= {}; continue; }
    const [, key, value] = line.match(/^([\w-]+)\s*=\s*(.*)$/) ?? [];
    if (key) section[key] = value.replace(/^(['"])(.*)\1$/, '$2');
  }
  return config;
}

test('fly.toml keeps one always-on 256 MB Machine with the database on the volume', () => {
  const fly = readFlyToml();
  assert.equal(fly.primary_region, 'iad');
  assert.equal(fly.http_service.auto_stop_machines, 'off');
  assert.equal(fly.http_service.auto_start_machines, 'true');
  assert.equal(fly.http_service.min_machines_running, '1');
  assert.equal(fly.http_service.internal_port, '8080');
  assert.equal(fly.env.PORT, fly.http_service.internal_port);
  assert.equal(fly.vm.size, 'shared-cpu-1x');
  assert.equal(fly.vm.memory, '256mb');
  assert.equal(fly.env.TRUST_PROXY, 'fly');
  const volume = fly.mounts?.destination;
  assert.ok(volume, 'fly.toml mounts no volume');
  assert.ok(fly.env.DB_PATH?.startsWith(`${volume}/`), `DB_PATH ${fly.env.DB_PATH} is not on the volume at ${volume}`);
});

test('the image gets only the app files, never .env or a database', () => {
  const dockerfile = lines('Dockerfile');
  assert.equal(dockerfile[0], 'FROM node:24-slim');
  assert.equal(dockerfile.at(-1), 'CMD ["node", "server.js"]');
  for (const line of dockerfile.filter(l => l.startsWith('COPY '))) {
    for (const source of line.split(/\s+/).slice(1, -1)) {
      assert.notEqual(resolve(root, source), resolve(root), `${line} copies the whole folder`);
      // scripts/ is not part of the repository, so a fresh clone lacks it.
      if (source !== 'scripts') assert.ok(existsSync(join(root, source)), `${line}: ${source} does not exist`);
    }
  }
  const ignored = lines('.dockerignore');
  for (const pattern of ['**/.env*', '**/*.db', '**/*.db-*', '.claude']) assert.ok(ignored.includes(pattern), `.dockerignore lacks ${pattern}`);
});

test('files a restore leaves beside the database stay out of git and the image', () => {
  assert.ok(lines('.gitignore').includes('*.db.*'), '.gitignore lacks *.db.*, so stackillion.db.before-restore could be committed');
  assert.ok(lines('.dockerignore').includes('**/*.db.*'), '.dockerignore lacks **/*.db.*, so a restore file could ship in the image');
});

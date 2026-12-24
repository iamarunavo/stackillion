// Live checks against npm and PyPI, cached so a repeat guess is instant.
const DAY = 86_400_000;
const NAME = {
  npm: /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/,
  pypi: /^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$/,
};

export class ServiceDown extends Error {}

export function packageChecker(db, fetcher = fetch) {
  const read = db.prepare('SELECT value, fetched_at FROM cache WHERE key = ?');
  const write = db.prepare('INSERT OR REPLACE INTO cache (key, value, fetched_at) VALUES (?, ?, ?)');

  async function getJson(url) {
    let res;
    try {
      res = await fetcher(url, { signal: AbortSignal.timeout(4000), headers: { 'user-agent': 'stackillion/0.1' } });
    } catch (error) {
      throw new ServiceDown(error.message);
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new ServiceDown(`${res.status} from ${new URL(url).host}`);
    return res.json();
  }

  async function downloads(registry, name) {
    const url = registry === 'npm'
      ? `https://api.npmjs.org/downloads/point/last-week/${name}`
      : `https://pypistats.org/api/packages/${name}/recent`;
    try {
      const body = await getJson(url);
      const n = registry === 'npm' ? body?.downloads : body?.data?.last_week;
      return Number.isFinite(n) ? n : null;
    } catch (error) {
      if (error instanceof ServiceDown) return null;
      throw error;
    }
  }

  /** Returns { name, text, downloads } or null if there is no such package. */
  return async function lookup(registry, raw) {
    const name = String(raw).trim().toLowerCase();
    if (name.length > 100 || !NAME[registry].test(name)) return null;
    const key = `${registry}:${name}`;
    const hit = read.get(key);
    // Entries without a download count are retried after an hour.
    if (hit) {
      const value = JSON.parse(hit.value);
      const ttl = value && value.downloads == null ? DAY / 24 : DAY;
      if (Date.now() - hit.fetched_at < ttl) return value;
    }
    const meta = await getJson(registry === 'npm'
      ? `https://registry.npmjs.org/${name.replace('/', '%2f')}/latest`
      : `https://pypi.org/pypi/${name}/json`);
    let value = null;
    if (meta) {
      const info = registry === 'npm' ? meta : meta.info;
      const text = [info.name, info.description, info.summary, [info.keywords].flat().join(' '), (info.classifiers || []).join(' ')]
        .join(' ').toLowerCase();
      // npm keeps placeholders for removed malicious names; they do not count.
      const placeholder = registry === 'npm' && (/security holding package/.test(text) || info.version === '0.0.1-security');
      if (!placeholder) value = { name, text, downloads: await downloads(registry, name) };
    }
    write.run(key, JSON.stringify(value), Date.now());
    return value;
  };
}

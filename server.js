import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createGame, openDb } from './lib/game.js';

// Only these files are ever served. Answer lists stay on the server.
const FILES = {
  '/': ['public/index.html', 'text/html'],
  '/app.js': ['public/app.js', 'text/javascript'],
  '/stats.js': ['public/stats.js', 'text/javascript'],
  '/duck.js': ['public/duck.js', 'text/javascript'],
  '/rise.js': ['public/rise.js', 'text/javascript'],
};

export function createApp(game) {
  return createServer(async (req, res) => {
    const send = (status, type, body) => {
      res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.end(body);
    };
    const json = (status, value) => send(status, 'application/json', JSON.stringify(value));
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      if (req.method === 'GET' && Object.hasOwn(FILES, path)) {
        const [file, type] = FILES[path];
        return send(200, type, await readFile(new URL(file, import.meta.url)));
      }
      if (req.method !== 'POST' || !path.startsWith('/api/')) return json(404, { error: 'not found' });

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
        '/api/start': () => game.start(),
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
  const game = createGame({ db: openDb(process.env.DB_PATH || 'stackillion.db') });
  const port = Number(process.env.PORT) || 3000;
  createApp(game).listen(port, () => console.log(`Stackillion on http://localhost:${port}`));
}

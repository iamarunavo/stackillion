// The game with a stub judge, so browser tests need no network and no API key.
import { createApp } from '../server.js';
import { createGame, openDb } from '../lib/game.js';
import { stubJudge } from './support.mjs';

const port = Number(process.env.PORT);
createApp(createGame({ db: openDb(':memory:'), judge: stubJudge }), { limiter: { allow: () => true } }).listen(port, () => console.log(`Stackillion test server on ${port}`));

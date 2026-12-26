import test from 'node:test';
import assert from 'node:assert/strict';
import { RANKS, rankFor, recordDay, streak, best, lastDays, cleanHistory, rarity, crowdLine, untilNext } from '../public/stats.js';
import { createGame, openDb } from '../lib/game.js';
import { createApp } from '../server.js';

test('a total score lands on Krillion-style bands with our rank names', () => {
  const names = score => rankFor(score).name;
  assert.equal(names(0), 'Boilerplate');
  assert.equal(names(150), 'Boilerplate');
  assert.equal(names(151), 'Stack Overflow');
  assert.equal(names(250), 'Stack Overflow');
  assert.equal(names(251), 'Side project');
  assert.equal(names(350), 'Side project');
  assert.equal(names(351), 'Legacy code');
  assert.equal(names(449), 'Legacy code');
  assert.equal(names(450), '1 in a stackillion');
  assert.equal(names(700), '1 in a stackillion');
  assert.deepEqual(RANKS.map(r => r.hat), ['none', 'hardhat', 'headset', 'shades', 'crown']);
  assert.equal(rankFor(300).index, 2);
  assert.ok(rankFor(300).verdict.length > 10);
});

test('recording a day keeps the best score and does not mutate the old history', () => {
  const first = recordDay({}, '2027-01-02', 300);
  assert.deepEqual(first, { '2027-01-02': 300 });
  assert.deepEqual(recordDay(first, '2027-01-02', 200), { '2027-01-02': 300 });
  assert.deepEqual(recordDay(first, '2027-01-02', 410), { '2027-01-02': 410 });
  assert.deepEqual(first, { '2027-01-02': 300 });
});

test('history keeps only the 60 most recent days', () => {
  let history = {};
  for (let d = 1; d <= 70; d++) history = recordDay(history, new Date(Date.UTC(2027, 0, d)).toISOString().slice(0, 10), d);
  const dates = Object.keys(history).sort();
  assert.equal(dates.length, 60);
  assert.equal(dates[0], '2027-01-11');
  assert.equal(dates.at(-1), '2027-03-11');
});

test('the streak counts consecutive days up to today, or up to yesterday if today is unplayed', () => {
  const h = { '2027-01-01': 100, '2027-01-02': 200, '2027-01-03': 50, '2027-01-05': 10 };
  assert.equal(streak(h, '2027-01-03'), 3);
  assert.equal(streak(h, '2027-01-04'), 3, 'today not played yet keeps yesterday\'s streak');
  assert.equal(streak(h, '2027-01-05'), 1, 'a gap breaks it');
  assert.equal(streak(h, '2027-01-07'), 0);
  assert.equal(streak({}, '2027-01-07'), 0);
});

test('best is the highest score ever, or 0 with no history', () => {
  assert.equal(best({ a: 5, b: 90, c: 12 }), 90);
  assert.equal(best({}), 0);
});

test('lastDays gives a fixed window ending today, with null for days not played', () => {
  const days = lastDays({ '2027-01-03': 40, '2027-01-05': 70 }, '2027-01-05', 4);
  assert.deepEqual(days, [
    { date: '2027-01-02', score: null },
    { date: '2027-01-03', score: 40 },
    { date: '2027-01-04', score: null },
    { date: '2027-01-05', score: 70 },
  ]);
});

test('saved history from the browser is cleaned before use', () => {
  assert.deepEqual(cleanHistory(null), {});
  assert.deepEqual(cleanHistory('nope'), {});
  assert.deepEqual(cleanHistory([1, 2]), {});
  assert.deepEqual(
    cleanHistory({ '2027-01-02': 300, 'tomorrow': 5, '2027-01-03': 'x', '2027-01-04': -3, '2027-01-05': 900, '2027-01-06': 12.6 }),
    { '2027-01-02': 300, '2027-01-06': 13 },
  );
});

test('the browser helper files are served', async () => {
  const game = createGame({ db: openDb(':memory:'), fetcher: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
  const app = createApp(game).listen(0);
  try {
    const base = `http://localhost:${app.address().port}`;
    for (const file of ['/stats.js', '/duck.js', '/rise.js', '/motion.js', '/scene.js']) {
      const res = await fetch(base + file);
      assert.equal(res.status, 200, file);
      assert.match(res.headers.get('content-type'), /javascript/);
    }
  } finally {
    app.close();
  }
});

test('rarity puts each snapped score in its block tier, from a miss to 1 in a stackillion', () => {
  assert.deepEqual([0, 10, 15, 30, 60, 85, 100].map(rarity), [0, 1, 2, 3, 4, 5, 6]);
});

test('the crowd line only says nobody else gave an answer when that is true', () => {
  assert.equal(crowdLine({ share: null, same: 0 }), 'First answer on record.');
  assert.equal(crowdLine({ share: 0, same: 0 }), 'Nobody else has said this yet.');
  assert.equal(crowdLine({ share: 0, same: 1 }), 'Less than 1% of players said it.', '1 of 300 rounds to 0%');
  assert.equal(crowdLine({ share: 12, same: 3 }), '12% of players said it.');
});

test('both pages link a tab icon that the server sends as an SVG', async () => {
  const app = createApp({}).listen(0);
  try {
    const base = `http://localhost:${app.address().port}`;
    for (const page of ['/', '/about.html']) {
      const icon = (await (await fetch(base + page)).text()).match(/<link rel="icon"[^>]*href="([^"]+)"/)?.[1];
      const res = await fetch(base + icon);
      assert.equal(res.status, 200, `${page} links ${icon}`);
      assert.match(res.headers.get('content-type'), /^image\/svg\+xml/);
    }
  } finally {
    app.close();
  }
});

test('the wait for the next stack runs to midnight in New York after the round', () => {
  const at = time => untilNext('2027-03-01', Date.parse(time));
  assert.equal(at('2027-03-02T00:48:00Z'), '4 h 12 min');
  assert.equal(at('2027-03-02T04:30:30Z'), '30 min', 'part minutes round up');
  assert.equal(at('2027-03-02T04:00:00Z'), '1 h');
  assert.equal(at('2027-03-02T04:59:59Z'), '1 min');
  assert.equal(at('2027-03-02T05:00:00Z'), null);
});

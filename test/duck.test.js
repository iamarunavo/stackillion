import test from 'node:test';
import assert from 'node:assert/strict';
import { cranePlace, HATS, HEAD, HEIGHT, LEG, PALETTE, STATES, TORSO, WIDTH, drawDuck, isDecember, spriteRuns } from '../public/duck.js';
import { RANKS } from '../public/stats.js';

/** A canvas context that records what lands on each pixel. */
function recorder() {
  const pixels = new Map();
  let calls = 0, fill;
  return {
    pixels,
    get calls() { return calls; },
    set fillStyle(c) { fill = c; },
    fillRect(x, y, w, h) {
      calls++;
      for (const n of [x, y, w, h]) assert.ok(Number.isInteger(n), `fillRect(${x}, ${y}, ${w}, ${h}) is off the pixel grid`);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) pixels.set(`${x + i},${y + j}`, fill);
    },
  };
}
const picture = options => { const ctx = recorder(); drawDuck(ctx, 0, 0, 1, options); return ctx.pixels; };
const same = (a, b) => assert.deepEqual([...a].sort(), [...b].sort());

test('the body maps only use palette colours and one row width', () => {
  for (const row of [...TORSO.rows, ...HEAD.rows]) {
    assert.equal(row.length, WIDTH, `row "${row}"`);
    for (const ch of row) assert.ok(ch === '.' || ch in PALETTE, `unknown colour "${ch}"`);
  }
});

test('there is a hat for every rank, plus the Santa hat', () => {
  assert.deepEqual(Object.keys(HATS).sort(), ['crown', 'hardhat', 'headset', 'none', 'santa', 'shades']);
  for (const rank of RANKS) assert.ok(rank.hat in HATS, rank.hat);
});

test('every pose and hat is a whole sprite inside its box, in few enough rectangles to draw each frame', () => {
  for (const state of STATES) for (const hat of Object.keys(HATS)) for (const ms of [0, 60, 200, 1234]) {
    const { runs, clipped } = spriteRuns({ state, hat, ms });
    const name = `${state}/${hat}/${ms}`;
    assert.equal(clipped, 0, `${name} loses pixels at the edge`);
    assert.ok(runs.length < 420, `${name} needs ${runs.length} rectangles`);
    for (const [x, y, w, colour] of runs) {
      assert.ok(x >= 0 && y >= 0 && x + w <= WIDTH && y < HEIGHT, `${name} run at ${x},${y}`);
      assert.match(colour, /^#[0-9a-f]{6}$/);
    }
  }
});

test('a frame is composed once, then reused', () => {
  assert.equal(spriteRuns({ state: 'idle', ms: 200 }), spriteRuns({ state: 'idle', ms: 300 }));
});

test('every hat and state looks different', () => {
  const looks = options => JSON.stringify(spriteRuns(options).runs);
  assert.equal(new Set(Object.keys(HATS).map(hat => looks({ hat }))).size, Object.keys(HATS).length);
  assert.equal(new Set(STATES.map(state => looks({ state, ms: 200 }))).size, STATES.length);
});

test('idle nods without lifting off the platform', () => {
  const [up, down] = [200, 2000].map(ms => picture({ state: 'idle', ms }));
  const rows = pixels => [...pixels.keys()].map(k => Number(k.split(',')[1]));
  assert.notEqual(Math.min(...rows(up)), Math.min(...rows(down)));
  for (const pixels of [up, down]) assert.equal(Math.max(...rows(pixels)), HEIGHT - 1);
});

test('idle blinks, cheer flaps and hops, worried shakes', () => {
  assert.notEqual(spriteRuns({ state: 'idle', ms: 50 }), spriteRuns({ state: 'idle', ms: 200 }));
  assert.notEqual(spriteRuns({ state: 'cheer', ms: 0 }), spriteRuns({ state: 'cheer', ms: 200 }));
  const top = pixels => Math.min(...[...pixels.keys()].map(k => Number(k.split(',')[1])));
  assert.ok(top(picture({ state: 'cheer', ms: 236 })) < top(picture({ state: 'cheer', ms: 0 })));
  const left = pixels => Math.min(...[...pixels.keys()].map(k => Number(k.split(',')[0])));
  assert.notEqual(left(picture({ state: 'worried', ms: 0 })), left(picture({ state: 'worried', ms: 80 })));
});

test('reduced motion holds one frame', () => {
  for (const state of STATES) same(picture({ state, ms: 60, still: true }), picture({ state, ms: 990, still: true }));
});

test('it draws on the pixel grid at any scale and position', () => {
  for (const state of STATES) for (const scale of [1, 2, 3]) {
    const ctx = recorder();
    drawDuck(ctx, 10.4, 7.7, scale, { state, ms: 777 });
    assert.ok(ctx.pixels.size > 600 * scale * scale, `${state} at ${scale}`);
  }
});

test('Santa season is December only', () => {
  assert.equal(isDecember(new Date(2026, 11, 24)), true);
  assert.equal(isDecember(new Date(2027, 0, 2)), false);
  assert.equal(isDecember(new Date(2027, 10, 30)), false);
});

// Canvas sizes, sample heights for a settled tower's top (highest first), and a three-line prompt card, all in canvas pixels.
const SCREENS = [
  { name: 'phone 390x844', width: 130, tops: [101, 160, 214], blockWidth: 54, card: { right: 125, bottom: 51 } },
  { name: 'short 1280x620', width: 320, tops: [56, 80, 105], blockWidth: 64, card: { right: 99, bottom: 34 } },
  { name: 'desktop 1280x800', width: 320, tops: [72, 100, 150], blockWidth: 64, card: { right: 99, bottom: 34 } },
];

test('the crane keeps Ducky on screen, off the stack and clear of the prompt card', () => {
  for (const { name, tops, ...screen } of SCREENS) for (const top of tops) for (const aside of [0, 1]) for (const sway of [-10, 10]) {
    const { x, y } = cranePlace({ ...screen, top, aside, sway }), at = `${name}, top ${top}, aside ${aside}`;
    assert.ok(y - HEIGHT >= 0, `${at}: head above the screen`);
    assert.ok(x + WIDTH / 2 <= screen.width, `${at}: off the right edge`);
    if (screen.card.right > x - WIDTH / 2) assert.ok(y - HEIGHT >= screen.card.bottom, `${at}: under the card`);
    if (!aside) assert.ok(y + LEG < top, `${at}: platform on the stack`);
  }
});

test('swung aside, Ducky leaves the whole width of a falling block clear', () => {
  for (const { tops: [top], ...screen } of SCREENS) {
    const { x } = cranePlace({ ...screen, top, aside: 1, sway: 10 });
    assert.ok(x - WIDTH / 2 > screen.width / 2 + screen.blockWidth / 2);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { duckPlace, HATS, HEAD, HEIGHT, PALETTE, STATES, TORSO, WIDTH, drawDuck, isDecember, spriteRuns } from '../public/duck.js';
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

test('idle nods while the body stays put', () => {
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

// Everything in canvas pixels. `asked` is the centred prompt card and `up` the same card after a block drops.
const SCREENS = {
  phone: { width: 130, blockWidth: 54, dockTop: 226, asked: { left: 5, top: 56, right: 125, bottom: 108 }, up: { left: 5, top: 5, right: 125, bottom: 27 } },
  small: { width: 107, blockWidth: 44, dockTop: 134, asked: { left: 5, top: 38, right: 102, bottom: 84 }, up: { left: 5, top: 5, right: 102, bottom: 27 } },
  short: { width: 320, blockWidth: 64, dockTop: 115, asked: { left: 90, top: 31, right: 230, bottom: 62 }, up: { left: 90, top: 4, right: 230, bottom: 18 } },
  desktop: { width: 320, blockWidth: 64, dockTop: 160, asked: { left: 90, top: 40, right: 230, bottom: 71 }, up: { left: 90, top: 4, right: 230, bottom: 18 } },
};
const at = (screen, card, more) => duckPlace({ ...SCREENS[screen], card: SCREENS[screen][card], ms: 0, still: false, climb: 0, ...more });
const TIMES = Array.from({ length: 200 }, (_, n) => n * 50);
const NARROW_OVERLAP = 6; // how far he may reach behind the tower where the space beside it is narrower than he is

test('Ducky floats on screen, left of the tower and clear of the card and the dock', () => {
  for (const [name, { width, blockWidth, dockTop, ...cards }] of Object.entries(SCREENS)) for (const state of ['asked', 'up']) for (const climb of [0, 20, 90]) for (const ms of TIMES) {
    const place = at(name, state, { climb, ms }), where = `${name}, card ${state}, climb ${climb}, ${ms} ms`, card = cards[state];
    if (!place) {
      assert.equal(`${name} ${state}`, 'small asked', `${where}: he has room but is missing`);
      continue;
    }
    const { x, y } = place, tower = (width - blockWidth) / 2;
    assert.ok(x >= 0 && y >= 0, `${where}: off the screen`);
    if (tower > WIDTH) assert.ok(x + WIDTH < tower, `${where}: on the tower`);
    else assert.ok(x + WIDTH - tower <= NARROW_OVERLAP, `${where}: too far over the tower`);
    assert.ok(y + HEIGHT <= dockTop, `${where}: on the dock`);
    assert.ok(x + WIDTH <= card.left || x >= card.right || y >= card.bottom || y + HEIGHT <= card.top, `${where}: on the card`);
  }
});

test('Ducky is left out where he has no room', () => {
  assert.equal(at('phone', 'asked', { dockTop: 140 }), null, 'a phone keyboard is open');
  assert.equal(at('small', 'asked'), null, 'a small phone with the card in the centre');
  assert.equal(at('desktop', 'up', { width: 90, blockWidth: 37 }), null, 'too narrow beside the tower');
});

test('Ducky bobs by at most 3 px, and not at all under reduced motion', () => {
  const heights = still => TIMES.map(ms => at('desktop', 'asked', { ms, still }).y);
  const bobbing = heights(false);
  const travel = Math.max(...bobbing) - Math.min(...bobbing);
  assert.ok(travel > 0 && travel <= 3, `he moves ${travel} px`);
  assert.equal(new Set(heights(true)).size, 1);
});

test('Ducky dips by at most 8 px while the view climbs, then returns', () => {
  const rest = at('desktop', 'up').y;
  for (const climb of [10, 60, 200]) {
    const dip = at('desktop', 'up', { climb }).y - rest;
    assert.ok(dip > 0 && dip <= 8, `climb ${climb}: dips ${dip} px`);
  }
  assert.equal(at('desktop', 'up', { climb: 0 }).y, rest);
});

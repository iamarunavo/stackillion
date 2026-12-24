import test from 'node:test';
import assert from 'node:assert/strict';
import { BODY, HATS, PALETTE, SIZE, STATES, drawDuck, isDecember } from '../public/duck.js';

test('the sprite is a clean 16 by 16 grid that only uses palette colours', () => {
  assert.equal(BODY.length, SIZE);
  for (const row of BODY) {
    assert.equal(row.length, SIZE, `row "${row}"`);
    for (const ch of row) assert.ok(ch === '.' || ch in PALETTE, `unknown colour "${ch}"`);
  }
});

test('every hat stays inside the sprite grid and uses palette colours', () => {
  assert.deepEqual(Object.keys(HATS).sort(), ['crown', 'hardhat', 'headset', 'none', 'santa', 'shades']);
  for (const [name, parts] of Object.entries(HATS)) {
    for (const [x, y, run] of parts) {
      assert.ok(x >= 0 && y >= 0 && y < SIZE && x + run.length <= SIZE, `${name} part at ${x},${y} "${run}"`);
      for (const ch of run) assert.ok(ch in PALETTE, `${name} uses unknown colour "${ch}"`);
    }
  }
});

test('drawing every state and hat paints pixels without throwing, still or moving', () => {
  for (const state of STATES) for (const hat of Object.keys(HATS)) for (const still of [true, false]) {
    let painted = 0;
    const ctx = { fillRect() { painted++; }, set fillStyle(_) {} };
    drawDuck(ctx, 10, 10, 2, { state, hat, ms: 1234, still });
    assert.ok(painted > 40, `${state}/${hat}/${still} painted ${painted}`);
  }
});

test('Santa season is December only', () => {
  assert.equal(isDecember(new Date(2026, 11, 24)), true);
  assert.equal(isDecember(new Date(2027, 0, 2)), false);
  assert.equal(isDecember(new Date(2027, 10, 30)), false);
});

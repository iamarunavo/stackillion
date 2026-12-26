import test from 'node:test';
import assert from 'node:assert/strict';
import { FRAME_MS, dropAt, approach, dustAt } from '../public/motion.js';

const RATES = [30, 60, 144, 165];
const near = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-6, `${message}: ${a} and ${b}`);

/** Runs `step(frames)` at `hz` for `seconds`. */
const play = (hz, seconds, step) => { for (let i = 0; i < hz * seconds; i++) step(1000 / hz / FRAME_MS); };

test('a block falls exactly as the old 60 Hz loop did', () => {
  let drop = 90, v = 0, n = 0;
  while (true) {
    v += .55; drop -= v; n++;
    if (drop <= 0) break;
    near(dropAt(n).drop, drop, `frame ${n}`);
    assert.equal(dropAt(n).hit, false);
  }
  assert.equal(dropAt(n).hit, true, 'lands by the same frame');
});

test('a landed block bounces once, a little, and rests', () => {
  const after = Array.from({ length: 600 }, (_, i) => dropAt(18 + i / 10));
  assert.ok(after.every(b => b.hit && b.drop >= 0 && b.drop < 3));
  assert.ok(Math.max(...after.map(b => b.drop)) > 1.4);
  assert.equal(dropAt(26).drop, 0);
  assert.equal(dropAt(1e6).drop, 0);
});

test('a block lands at the same time at every refresh rate, within one frame', () => {
  for (const hz of RATES) {
    let n = 0;
    while (!dropAt(n * 60 / hz).hit) n++;
    const ms = n * 1000 / hz;
    assert.ok(ms >= 290 && ms <= 290 + 1000 / hz + 5, `${hz} Hz lands at ${ms} ms`);
  }
});

test('easing covers the same distance at every refresh rate, and matches the old 60 Hz step', () => {
  let old = 0;
  for (let i = 0; i < 60; i++) old += (200 - old) * .07;
  for (const hz of RATES) {
    let value = 0;
    play(hz, 1, frames => { value = approach(value, 200, .07, frames); });
    near(value, old, `${hz} Hz`);
  }
});

test('easing arrives instead of creeping forever', () => {
  assert.equal(approach(99.99, 100, .07, 1, .05), 100);
  assert.notEqual(approach(90, 100, .07, 1, .05), 100);
});

test('dust follows the old 60 Hz path', () => {
  const p = { x: 5, y: 50, vx: 1.2, vy: -2 };
  let { x, y, vy } = p;
  for (let n = 1; n <= 40; n++) {
    x += p.vx; y += vy; vy += .07;
    near(dustAt(p, n).x, x, `x ${n}`);
    near(dustAt(p, n).y, y, `y ${n}`);
  }
});

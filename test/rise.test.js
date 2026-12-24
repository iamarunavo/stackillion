import test from 'node:test';
import assert from 'node:assert/strict';
import { riseFor, liftAt } from '../public/rise.js';

const TIERS = [10, 15, 30, 60, 85, 100];

test('a miss does not climb', () => {
  assert.equal(riseFor(0, 200), null);
});

test('the climb runs from 0.4 s to 1.5 s, inside the 2.2 s reveal', () => {
  assert.equal(riseFor(10, 200).ms, 400);
  assert.equal(riseFor(100, 200).ms, 1500);
});

test('a better answer climbs farther and for longer', () => {
  const rises = TIERS.map(p => riseFor(p, 200));
  for (let i = 1; i < rises.length; i++) {
    assert.ok(rises[i].px > rises[i - 1].px, `distance at ${TIERS[i]}`);
    assert.ok(rises[i].ms >= rises[i - 1].ms, `time at ${TIERS[i]}`);
  }
  assert.ok(riseFor(100, 280).px > riseFor(100, 200).px, 'a taller screen climbs farther');
});

test('the camera kicks up, peaks, and settles back to the stack', () => {
  const rise = riseFor(100, 200);
  assert.equal(liftAt(rise, 0), 0);
  assert.equal(liftAt(rise, rise.ms), 0);
  assert.equal(liftAt(rise, rise.ms + 500), 0, 'nothing after the end');
  assert.equal(liftAt(rise, -50), 0, 'nothing before the start');
  const samples = Array.from({ length: 101 }, (_, i) => liftAt(rise, rise.ms * i / 100));
  assert.ok(samples.every(v => v >= 0 && v <= rise.px + 1e-9));
  assert.ok(Math.abs(Math.max(...samples) - rise.px) < 1e-6, 'it reaches the full distance');
  const peak = samples.indexOf(Math.max(...samples));
  assert.ok(peak < 50, 'the kick up is quicker than the settle');
});

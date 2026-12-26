import test from 'node:test';
import assert from 'node:assert/strict';
import { dayAt, dayEnd } from '../public/day.js';

const HOUR = 3_600_000;

test('a day runs from midnight to midnight in New York', () => {
  assert.equal(dayAt(Date.parse('2026-12-27T04:59:59Z')), '2026-12-26');
  assert.equal(dayAt(Date.parse('2026-12-27T05:00:00Z')), '2026-12-27');
  assert.equal(dayAt(Date.parse('2027-07-01T04:00:00Z')), '2027-07-01');
  assert.equal(dayEnd('2026-12-26'), Date.parse('2026-12-27T05:00:00Z'));
});

test('the clock changes make a 23-hour and a 25-hour day', () => {
  assert.equal(dayEnd('2027-03-14') - dayEnd('2027-03-13'), 23 * HOUR);
  assert.equal(dayEnd('2027-11-07') - dayEnd('2027-11-06'), 25 * HOUR);
});

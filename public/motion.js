// Motion as a function of elapsed time, so every refresh rate shows the same speed. Constants are per 1/60 s frame.
// No drawing here, so it can be tested.
export const FRAME_MS = 1000 / 60;

const FALL_FROM = 90;
const GRAVITY = .55;
const BOUNCE = 2; // upward speed after the first contact
const DUST_GRAVITY = .07;

const fallen = n => GRAVITY * n * (n + 1) / 2;
const LANDS_AT = (Math.sqrt(1 + 8 * FALL_FROM / GRAVITY) - 1) / 2;

/** Height of a dropped block above its resting place after `n` frames, and whether it has touched down. */
export function dropAt(n) {
  if (n < LANDS_AT) return { drop: FALL_FROM - fallen(n), hit: false };
  const m = n - LANDS_AT;
  return { drop: Math.max(0, BOUNCE * m - fallen(m)), hit: true };
}

/** Moves `value` toward `target`, closing `rate` of the gap per frame. Within `near` it arrives. */
export function approach(value, target, rate, frames, near = 0) {
  const gap = (target - value) * (1 - rate) ** frames;
  return Math.abs(gap) <= near ? target : target - gap;
}

/** Where a dust particle is `n` frames after it left (x, y). */
export const dustAt = (p, n) => ({ x: p.x + p.vx * n, y: p.y + p.vy * n + DUST_GRAVITY * n * (n - 1) / 2 });

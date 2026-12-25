// How far and how long the camera climbs after a block lands. No drawing here, so it can be tested.
const MIN_MS = 400;
const MAX_MS = 1500;
const KICK = .3; // share of the climb spent going up; the rest is the settle back
const FIRST_TIER = 10; // the lowest score that climbs
const SCORE_SPAN = 100 - FIRST_TIER;
const PX_PER_POINT = .003; // times the scene height

/** Distance (scene pixels) and length of the climb for an answer worth `points`, or null for a miss. */
export function riseFor(points, sceneHeight) {
  if (points <= 0) return null;
  const share = Math.min(1, Math.max(0, (points - FIRST_TIER) / SCORE_SPAN));
  return { ms: Math.round(MIN_MS + (MAX_MS - MIN_MS) * share), px: points * sceneHeight * PX_PER_POINT };
}

/** Extra camera height `elapsed` ms into a climb: a quick kick up, then a slow settle back to 0. */
export function liftAt(rise, elapsed) {
  const k = elapsed / rise.ms;
  if (k <= 0 || k >= 1) return 0;
  if (k < KICK) return rise.px * (1 - (1 - k / KICK) ** 3);
  const s = (k - KICK) / (1 - KICK);
  return rise.px * (1 - s * s * (3 - 2 * s));
}

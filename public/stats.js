// Rank bands and the player's own history. Pure functions: no DOM, no storage, so they are easy to test.
import { dayEnd } from './day.js';

/** Total-score bands for a 7-prompt round (max 700), with the hat Ducky wears at each rank. */
export const RANKS = [
  { min: 0, name: 'Boilerplate', hat: 'none', verdict: 'The answers everyone gives. Plenty of stack left to climb.' },
  { min: 151, name: 'Stack Overflow', hat: 'hardhat', verdict: 'Top-voted territory. You know your way around the accepted answers.' },
  { min: 251, name: 'Side project', hat: 'headset', verdict: 'Rare. These live past the front page. Nice.' },
  { min: 351, name: 'Legacy code', hat: 'shades', verdict: 'Seriously obscure. Few people have even heard of these.' },
  { min: 450, name: '1 in a stackillion', hat: 'crown', verdict: 'Absurd. You know things nobody posts about.' },
];

export function rankFor(score) {
  let index = 0;
  RANKS.forEach((r, i) => { if (score >= r.min) index = i; });
  const next = RANKS[index + 1];
  return { ...RANKS[index], index, max: next ? next.min - 1 : 700 };
}

const KEEP_DAYS = 60;
const DAY = 86_400_000;
const shift = (date, n) => new Date(Date.parse(date) + n * DAY).toISOString().slice(0, 10);

/** How long until the game day `date` ends, in words, or null once it has. */
export function untilNext(date, now) {
  const minutes = Math.ceil((dayEnd(date) - now) / 60_000);
  if (minutes <= 0) return null;
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ');
}

/** Returns a new history with the day's best score kept, trimmed to the most recent days. */
export function recordDay(history, date, score) {
  const next = { ...history, [date]: Math.max(score, history[date] ?? 0) };
  const dates = Object.keys(next).sort();
  for (const old of dates.slice(0, Math.max(0, dates.length - KEEP_DAYS))) delete next[old];
  return next;
}

/** Consecutive days played, counted back from today, or from yesterday if today is not played yet. */
export function streak(history, today) {
  let day = history[today] != null ? today : shift(today, -1);
  let n = 0;
  while (history[day] != null) { n++; day = shift(day, -1); }
  return n;
}

export const best = history => Math.max(0, ...Object.values(history));

/** A fixed window of `n` days ending today; `score` is null on days not played. */
export function lastDays(history, today, n) {
  return Array.from({ length: n }, (_, i) => {
    const date = shift(today, i - (n - 1));
    return { date, score: history[date] ?? null };
  });
}

/** Saved history comes from storage the player can edit, so keep only well-formed days and scores. */
export function cleanHistory(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean = {};
  for (const [date, score] of Object.entries(raw)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(score) && score >= 0 && score <= 700) clean[date] = Math.round(score);
  }
  return clean;
}

/**
 * What the crowd did with an accepted answer. `share` is a rounded percentage, null when nobody has answered the
 * prompt; `same` is how many gave this answer before, because a share of 0 can still be a few players.
 */
export function crowdLine({ share, same }) {
  if (share == null) return 'First answer on record.';
  if (!same) return 'Nobody else has said this yet.';
  return share ? `${share}% of players said it.` : 'Less than 1% of players said it.';
}

/** A block's tier, from 0 for a miss and 1 for Boilerplate up to 6 for "1 in a stackillion". 2 is the "too clever" joke answer. */
export const rarity = pts => !pts ? 0 : pts >= 92 ? 6 : pts >= 72 ? 5 : pts >= 45 ? 4 : pts >= 22 ? 3 : pts >= 12 ? 2 : 1;

// Ducky, the rubber-duck mascot. Sprite data plus one drawing function that the scene and the result panel share.
// Each distinct frame is composed once into runs of one colour, then kept as a small canvas (or as runs where there is no DOM).

export const WIDTH = 36, HEIGHT = 40;
export const STATES = ['idle', 'cheer', 'sad', 'worried'];

export const PALETTE = {
  k: '#161a33', K: '#4a5596', // outline, dark glass
  Y: '#ffe690', y: '#f8c653', s: '#e9a53a', S: '#c9812c', n: '#a8622a', b: '#f29a5b', // feathers, wing line, cheek
  O: '#ffb066', o: '#ee8a3c', u: '#c4552f', m: '#7c2438', // bill and mouth
  H: '#9be8d8', t: '#3fb6a8', e: '#2f9287', T: '#1f6660', // teal
  P: '#f9a08c', r: '#e8685a', R: '#b84a3e', d: '#d84040', D: '#a82f3c', // coral and red
  w: '#fff8e0', W: '#d6c9b4', C: '#4fc3dc', c: '#a9e6f2',
};

// Facing right. `y` is the row the map starts on. The head sits over the neck and carries the face and hat with it.
export const TORSO = { y: 18, rows: [
  '.................kkkkkk.............',
  '...............kkyyyyyskk...........',
  '...k..........kyyyyyyyyysk..........',
  '..kYk........kyyyyyyyyyyssk.........',
  '.kYYyk.......kyyyyyyyyysssk.........',
  '.kYYyYk.....kyyyyyyyyyyssssk........',
  '.kYYYykkkkkkkyyyyyyyyysssSSk........',
  '.kYYYYYYYYYYYyyyyyyyyysssSSk........',
  '.kyYYYYYYYYYYYyyyyyyyysssssk........',
  '.kyYYYYYYYYYYYYYyyyyyyssyysyk.......',
  '..kYYYYYYYYYYYYYYYYYYYyyyyyyk.......',
  '..kyYYYYYYYYYYYYYYYYYyyyyyysk.......',
  '..kyYYYYYYYYYYYYYYYYyyyyyyysk.......',
  '..kyyyyyYYYYYYYYYYYyyyyyyyssk.......',
  '..kyyyyyyyyYYYyyyyyyyyyyysssk.......',
  '..kyyyyyyyyyyyyyyyyyyyyssssSk.......',
  '...kyyyyyyyyyyyyyyyyysssssSSk.......',
  '....kssyyyyyyyyyyssssssssSSk........',
  '.....ksssssssssssssssssSSSk.........',
  '......kssssssssssssSSSSSkk..........',
  '.......kkkssSSSSSSSSkkkk............',
  '..........kkkkkkkkkk................',
] };

export const HEAD = { y: 8, rows: [
  '................kkkkkkkk............',
  '..............kkYYYYYYYykk..........',
  '.............kYYYYYYYYYYYyk.........',
  '............kYYYYYYYYYYYYyyk........',
  '...........kYYYYYYYYYYYYYyyyk.......',
  '..........kYYYYYYYYYYYYYYyyyyk......',
  '..........kYYYYYYYYYYYYYYyyyyk......',
  '..........kYYYYYYYYYYYYYyyyysk......',
  '.........kYYYYYYYYYYYYYyyyyysyk.....',
  '.........kYYYYYYYYYYYYyyyyyyssk.....',
  '.........kyYYYYYYYYYyyyyyyysssk.....',
  '..........kyyYYYYyyyyyyyyysssk......',
  '..........kyyyyyyyyyyyyyysssSk......',
  '..........kyyyyyyyyyyyysssssSk......',
  '...........ksyyyyyyyyssssssSk.......',
  '............kssssssssssssSSk........',
  '..............sssssssssSSS..........',
  '................sssSSSSS............',
] };

// Overlays: { x, y, rows }, drawn over the body in order.
const WING = { x: 8, y: 27, rows: [
  '....nnnnn...',
  'nnnnYYYYYn..',
  'nYYYYYYyyyn.',
  '.nnYyyyyyysn',
  '.nYYyyyyyssn',
  '..nnnyyyssn.',
  '.....nnnnnn.',
] };
const WING_UP = { x: 6, y: 23, rows: [
  '.nn........',
  'nYYn.nn....',
  'nYYYnYYn...',
  '.nYYYYyyn..',
  '.nnYYYyyyn.',
  '..nYyyyyysn',
  '...nYyyyssn',
  '....nssssn.',
  '.....nnnn..',
] };
const BILL = { x: 26, y: 18, rows: [
  '.OOOkkk.',
  'ooooookk',
  'oooooook',
  '.uuuukk.',
  '...kkk..',
] };
const BILL_OPEN = { x: 26, y: 18, rows: [
  '.OOOOkkk.',
  'oooooookk',
  'ooooooook',
  'mmmmmkkk.',
  'uuuuuk...',
  '.uukk....',
  '..k......',
] };
const EYES = {
  open: [{ x: 23, y: 15, rows: ['kkw', 'kkk', 'kkk', 'kkk'] }],
  blink: [{ x: 22, y: 17, rows: ['kkkk'] }],
  happy: [{ x: 22, y: 16, rows: ['.kk.', 'k..k', 'k..k'] }],
  sad: [{ x: 22, y: 13, rows: ['..kk', '.kk.', '....', '.kkw', '.kkk', '.kkk'] }],
  wide: [{ x: 22, y: 13, rows: ['.kkk.', 'kwwwk', 'kwkkk', 'kwkkk', '.kkk.'] }],
};
const CHEEK = { x: 22, y: 20, rows: ['bbb'] };
const TEAR = { x: 22, y: 20, rows: ['..C', '.CC', '.cC'] };
const SWEAT = { x: 4, y: 15, rows: ['..C.', '..C.', '.CC.', 'CcCC', 'CcCC', '.CC.'] };

// Seen side on: the band runs over the crown to one ear cup.
const headphones = ([light, mid, dark, hole]) => ({ x: 12, y: 7, rows: [
  '..kkkk..',
  '..kLMk..',
  '..kLMk..',
  '..kLMk..',
  '..kLMk..',
  '..kLMk..',
  '..kLMk..',
  '.kkLMkk.',
  'kkLLMMkk',
  'kLMMMMMk',
  'kLMXXMDk',
  'kMMXXMDk',
  'kMMMMMDk',
  'kkMMMDkk',
  '.kkkkkk.',
].map(row => row.replace(/[LMDX]/g, ch => ({ L: light, M: mid, D: dark, X: hole })[ch])) });
const HEADPHONES = headphones('HteT');

// Drawn over the headphones. The tall hats hide the band but leave the ear cup showing.
export const HATS = {
  none: [],
  hardhat: [{ x: 8, y: 3, rows: [
    '........kkkkkk...........',
    '.....kkkPPrrRkkk.........',
    '....kPPkPPrrRkrrkk.......',
    '...kPPrkPPrrRkrrrrk......',
    '..kPPrrkPPrrRkrrrrRk.....',
    '..kPrrrkPPrrRkrrrrRRk....',
    '..kPrrrkPPrrRkrrrrRRk....',
    '.kkkkkkkkkkkkkkkkkkkkkkk.',
    'kPPPPPrrrrrrrrrrrrrrrrRRk',
    '.kRRRRRRRRRRRRRRRRRRRRRk.',
    '..kkkkkkkkkkkkkkkkkkkkk..',
  ] }],
  headset: [headphones('PrRm'), { x: 16, y: 21, rows: ['.k.....', '..k.kkk', '...kkrk', '....kkk'] }],
  shades: [{ x: 18, y: 14, rows: [
    'kkkkkkkkkkkk.',
    '...kKcKKKKKKk',
    '...kcKKKcKKKk',
    '...kKKKKKKKk.',
    '....kkkkkkk..',
  ] }],
  crown: [{ x: 11, y: 3, rows: [
    '.kk.....kk....kk.',
    'kwwk...kwwk..kwwk',
    'kwwwk.kwwwwkkwwwk',
    'kwwwwkwwwwwwwwwWk',
    'kwwttwwwrrwwttwWk',
    'kwwttwwwrrwwttwWk',
    'kWWWWWWWWWWWWWWWk',
    '.kkkkkkkkkkkkkkk.',
  ] }],
  santa: [{ x: 0, y: 1, rows: [
    '..............kkkkkk..........',
    '...........kkkddddddkkk.......',
    '.........kkddddddddddddkk.....',
    '.......kkdddddDDdddddddddk....',
    '......kddddkkkkddddddddddDk...',
    '.....kddkkk...kddddddddddDDk..',
    '....kddk......kdddddddddddDk..',
    '...kkkk.......kddddddddddDDk..',
    '..kwwwwk.....kkkkkkkkkkkkkkkk.',
    '.kwwwwwWk...kwwwwwwwwwwwwwwwwk',
    '.kwwwwWWk...kwwwwwwwwwwwwwwWWk',
    '..kwwWWk....kWWWWWWWWWWWWWWWWk',
    '...kkkk......kkkkkkkkkkkkkkkk.',
  ] }],
};

export const isDecember = (date = new Date()) => date.getMonth() === 11;

/** Each pose: the head's offset from idle, what moves with the head, and what stays on the body. */
const POSES = {
  idleUp: { head: [0, -1], face: [BILL, CHEEK, ...EYES.open], body: [WING] },
  idle: { face: [BILL, CHEEK, ...EYES.open], body: [WING] },
  blink: { face: [BILL, CHEEK, ...EYES.blink], body: [WING] },
  cheer: { head: [0, -1], face: [BILL_OPEN, CHEEK, ...EYES.happy], body: [WING] },
  cheerUp: { head: [0, -1], face: [BILL_OPEN, CHEEK, ...EYES.happy], body: [WING_UP] },
  sad: { head: [1, 2], face: [BILL, TEAR, ...EYES.sad], body: [{ ...WING, y: WING.y + 1 }] },
  worried: { face: [BILL, CHEEK, ...EYES.wide, SWEAT], body: [WING] },
};

function poseAt(state, ms, still) {
  if (state === 'cheer') return still || Math.floor(ms / 130) % 2 === 0 ? 'cheerUp' : 'cheer';
  if (state === 'idle' && !still) return ms % 3300 < 130 ? 'blink' : Math.sin(ms / 450) > 0 ? 'idleUp' : 'idle';
  return state;
}

function compose(pose, hat) {
  const { head: [hx, hy] = [0, 0], face, body } = POSES[pose];
  const grid = Array.from({ length: HEIGHT }, () => Array(WIDTH).fill('.'));
  let clipped = 0;
  const stamp = ({ x = 0, y, rows }, dx = 0, dy = 0) => rows.forEach((row, j) => [...row].forEach((ch, i) => {
    if (ch === '.') return;
    const cell = grid[y + dy + j]?.[x + dx + i];
    if (cell === undefined) clipped++;
    else grid[y + dy + j][x + dx + i] = ch;
  }));
  stamp(TORSO);
  for (const part of body) stamp(part);
  for (const part of [HEAD, ...face, HEADPHONES, ...HATS[hat] ?? []]) stamp(part, hx, hy);

  const runs = [];
  grid.forEach((row, y) => {
    for (let x = 0, w; x < WIDTH; x += w) {
      for (w = 1; row[x + w] === row[x];) w++;
      if (row[x] !== '.') runs.push([x, y, w, PALETTE[row[x]]]);
    }
  });
  return { runs, clipped };
}

const frames = new Map();
/** The frame for this moment, as [x, y, width, colour] runs one pixel high. Composed once and then reused. */
export function spriteRuns({ state = 'idle', hat = 'none', ms = 0, still = false } = {}) {
  const pose = poseAt(state, ms, still), key = `${pose}/${hat}`;
  if (!frames.has(key)) frames.set(key, compose(pose, hat));
  return frames.get(key);
}

function paint(ctx, runs, x, y, scale) {
  for (const [rx, ry, w, colour] of runs) {
    ctx.fillStyle = colour;
    ctx.fillRect(x + rx * scale, y + ry * scale, w * scale, scale);
  }
}

function toCanvas(runs) {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  paint(canvas.getContext('2d'), runs, 0, 0, 1);
  return canvas;
}

/**
 * Draws Ducky with its top-left corner at (x, y). `scale` is the size of one sprite pixel, a whole number.
 * state: idle (nods and blinks), cheer (hops and flaps), sad (droops), worried (sweats and shakes).
 * With `still` the animation is a single frame.
 */
export function drawDuck(ctx, x, y, scale, { state = 'idle', hat = 'none', ms = 0, still = false } = {}) {
  let dx = 0, dy = 0;
  if (!still) {
    if (state === 'cheer') dy = -Math.round(Math.abs(Math.sin(ms / 150)) * 5);
    else if (state === 'worried') dx = Math.floor(ms / 70) % 2;
  }
  const frame = spriteRuns({ state, hat, ms, still });
  const left = Math.round(x) + dx * scale, top = Math.round(y) + dy * scale;
  if (typeof document === 'undefined') return paint(ctx, frame.runs, left, top, scale);
  frame.canvas ??= toCanvas(frame.runs);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(frame.canvas, left, top, WIDTH * scale, HEIGHT * scale);
}

export const LEG = 6; // height of the crane platform Ducky stands on
const GAP = 30; // its usual height above the tower

/**
 * Where the platform hangs, in canvas pixels: `x` is its middle and `y` its top. `aside` runs from 0 (over the tower) to 1 (beside it).
 * card: { right, bottom } of the prompt card, which Ducky stays below when they would meet.
 */
export function cranePlace({ width, top, blockWidth, aside, sway = 0, card }) {
  const x = width / 2 + aside * (blockWidth / 2 + WIDTH / 2 + 2) + sway * (1 - aside);
  const ceiling = card.right > x - WIDTH / 2 ? card.bottom : 0;
  const y = Math.max(ceiling + HEIGHT + 2, top - GAP);
  // Over the tower, keeping off the blocks matters more than keeping below the card.
  return { x, y: aside > .9 ? y : Math.min(top - LEG - 2, y) };
}

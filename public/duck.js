// Ducky, the rubber-duck mascot. Sprite data plus one drawing function that the scene and the result panel share.
// Pixels are drawn with fillRect, so the same code works at any scale and under image-rendering: pixelated.

export const SIZE = 16;
export const STATES = ['idle', 'cheer', 'sad', 'worried'];

export const PALETTE = {
  y: '#f2b84b', Y: '#ffe08a', s: '#d8962f', o: '#ee8a3c', k: '#161a33', c: '#6fd8e8', w: '#fff8e0',
  r: '#e8685a', R: '#b84a3e', P: '#f4a79b', t: '#3fb6a8', T: '#2a7f76', d: '#d84040',
};

// Facing right. Head at the upper right, tail flicking up at the left, wing shaded on the side.
export const BODY = [
  '................',
  '................',
  '.........yyyy...',
  '........yYYyyy..',
  '........yYyyyyy.',
  '........yyyyyyoo',
  '.........yyyyyoo',
  '..y......yyyyy..',
  '.yy....yyyyyyyy.',
  'yyyyyyyyyyyyyyy.',
  '.yyyyyyyyyyyyyy.',
  '..yyysssssyyyy..',
  '...yyyyyyyyyy...',
  '....ssssssss....',
  '................',
  '................',
];

// [x, y, run of colours] drawn over the body, in order.
export const HATS = {
  none: [],
  hardhat: [[9, 1, 'PPrr'], [8, 2, 'rrrrrr'], [7, 3, 'RRRRRRRR']],
  headset: [[9, 1, 'tttt'], [8, 2, 't'], [13, 2, 't'], [7, 4, 'TT'], [7, 5, 'TT'], [7, 6, 'TT'], [8, 7, 'kkk'], [11, 7, 'r']],
  shades: [[9, 4, 'kkkkkk'], [11, 4, 'w']],
  crown: [[8, 0, 'w'], [10, 0, 'ww'], [13, 0, 'w'], [8, 1, 'wwwwww'], [8, 2, 'wwrrww']],
  santa: [[7, 3, 'wwwwwwww'], [8, 2, 'dddddd'], [7, 1, 'dddddd'], [6, 0, 'dddd'], [4, 0, 'ww'], [4, 1, 'ww']],
};

export const isDecember = (date = new Date()) => date.getMonth() === 11;

/**
 * Draws Ducky with its top-left corner at (x, y). `scale` is the size of one sprite pixel.
 * state: idle (bobs and blinks), cheer (hops and flaps), sad (droops), worried (sweats and shakes).
 * With `still` the animation is a single frame.
 */
export function drawDuck(ctx, x, y, scale, { state = 'idle', hat = 'none', ms = 0, still = false } = {}) {
  const t = still ? 0 : ms;
  let dx = 0, dy = 0, eye = 'k';
  const extras = [];
  if (state === 'cheer') {
    if (!still) dy = -Math.abs(Math.sin(t / 150)) * 4;
    if (still || Math.floor(t / 130) % 2 === 0) {
      extras.push([5, 11, 'yyyyy'], [3, 7, 'ss'], [3, 8, 's'], [4, 9, 'ss'], [5, 10, 's']); // wing up
    }
    extras.push([14, 6, 'kk'], [14, 7, 'oo']); // beak open
  } else if (state === 'sad') {
    dy = 1;
    eye = 's';
    extras.push([12, 5, 'c'], [12, 6, 'c']);
  } else if (state === 'worried') {
    if (!still && Math.floor(t / 70) % 2) dx = 1;
    extras.push([6, 2, 'c'], [6, 3, 'cc'], [6, 4, 'c']); // sweat
  } else if (!still) {
    dy = Math.round(Math.sin(t / 450));
    if (t % 3300 < 130) eye = 's'; // blink
  }

  const put = (cx, cy, ch) => {
    if (ch === '.') return;
    ctx.fillStyle = PALETTE[ch];
    ctx.fillRect(Math.round(x + (cx + dx) * scale), Math.round(y + (cy + dy) * scale), scale, scale);
  };
  BODY.forEach((row, cy) => { for (let cx = 0; cx < SIZE; cx++) put(cx, cy, row[cx]); });
  for (const [cx, cy, run] of extras) for (let i = 0; i < run.length; i++) put(cx + i, cy, run[i]);
  put(12, 4, eye);
  for (const [cx, cy, run] of HATS[hat] ?? []) for (let i = 0; i < run.length; i++) put(cx + i, cy, run[i]);
}

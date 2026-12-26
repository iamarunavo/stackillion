// The parts of the scene that hardly change, painted once onto small canvases that draw() copies every frame.
// A layer is a pair: `pic` for the scene and `glow` for the glow canvas.

/** A repeatable random number from 0 to 1. */
export const rnd = n => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

const DIGIT = ['111101101101111', '010110010010111']; // 3x5 pixel 0 and 1
const LED = ['#3fb6a8', '#7fbf6a', '#6fd8e8', '#f2b84b'];
const SPARK = ['#6fd8e8', '#6fd8e8', '#6fd8e8', '#f2b84b', '#e8685a'];

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c.getContext('2d');
}
const fill = (ctx, x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x | 0, y | 0, w | 0, h | 0); };
const layer = (w, h) => ({ pic: canvas(w, h), glow: canvas(w, h) });
const wipe = l => { for (const ctx of [l.pic, l.glow]) ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height); };

/** Fills a rectangle on both canvases of a layer. Small lights spread one pixel further on the glow side. */
function lit(l, x, y, w, h, c, strength = 1) {
  fill(l.pic, x, y, w, h, c);
  const grow = w <= 3 && h <= 3 ? 1 : 0;
  l.glow.globalAlpha = strength;
  fill(l.glow, (x | 0) - grow, (y | 0) - grow, (w | 0) + 2 * grow, (h | 0) + 2 * grow, c);
}

/** Wires are L-shaped: `len` across, then `jog` down. Each carries one or two data packets. */
function wire(n, x, y, len, jog) {
  const packets = Array.from({ length: 1 + (rnd(n + 5) > .55) }, (_, k) => (
    { period: 2200 + rnd(n * 3 + k) * 2600, phase: rnd(n * 7 + k + 11), colour: SPARK[rnd(n * 13 + k) * SPARK.length | 0] }));
  return { x, y, len, jog, packets };
}

function stars(W, H) {
  const sky = layer(W, H), all = Array.from({ length: 90 }, (_, n) => ({ x: rnd(n) * W, y: rnd(n + 9) * H, from: rnd(n + 3) }));
  let shown = -1;
  /** `up` runs from 0 at the ground to 1 in space. */
  return up => {
    if (up !== shown) {
      shown = up;
      wipe(sky);
      for (const s of all) if (s.from < .2 + up) lit(sky, s.x, s.y * (.25 + up * .75), 1, 1, '#fff8e0', .8);
    }
    return sky;
  };
}

/** A drifting row of binary digits. */
function cloud(n) {
  const ctx = canvas(28, 5);
  for (let k = 0; k < 6; k++) {
    const digit = DIGIT[rnd(n * 9 + k) < .5 ? 0 : 1];
    for (let i = 0; i < 15; i++) if (digit[i] === '1') fill(ctx, k * 5 + i % 3, i / 3, 1, 1, '#ffffff44');
  }
  return ctx.canvas;
}

/** One row of server-rack towers. `base` is the row of the layer that sits on the ground. */
function racks(W, still, seed, [c, par, w, h]) {
  const base = Math.ceil(h * 2.4) + 12, row = layer(W, base + 4), body = canvas(W, base + 4), lights = [];
  for (let x = 0, n = 0; x < W; x += w + 1, n++) {
    const bh = h + rnd(n + seed * 99) * h * 1.4, y = base - bh;
    fill(body, x, y, w, bh + 4, c);
    for (let ry = y + 4; ry < base; ry += 4) fill(body, x + 1, ry, w - 2, 1, '#00000040');
    for (let ry = y + 3, k = 0; ry < base - 3; ry += 4, k++) {
      const r = rnd(n * 31 + k * 7 + seed * 5), period = 900 + r * 2600, phase = r * 40;
      const isOn = still ? () => r < .7 : ms => r < .45 || Math.sin(ms / period + phase) > -.25;
      if (r < .8) lights.push({ x: x + 2, y: ry | 0, w: 2, h: 2, on: LED[(r * 40 | 0) % 4], off: '#00000066', glows: true, isOn });
      if (r > .3 && w > 10) lights.push({ x: x + w - 5, y: ry | 0, w: 3, h: 1, on: '#ffffff33', off: '#ffffff14', isOn });
    }
    const roof = rnd(n + 7 + seed * 50);
    if (roof > .78) { // cell mast with a red beacon
      fill(body, x + w / 2, y - 9, 1, 9, '#5a5a8a');
      lights.push({ x: x + w / 2 - 1, y: y - 11 | 0, w: 3, h: 2, on: '#e8685a', glows: true, isOn: ms => still || Math.sin(ms / 900 + n) > 0 });
    } else if (roof < .18) { // satellite dish
      fill(body, x + 2, y - 4, 6, 1, '#8a8ab5');
      fill(body, x + 3, y - 3, 4, 1, '#8a8ab5');
      fill(body, x + 5, y - 2, 1, 2, '#5a5a8a');
    }
  }
  row.pic.drawImage(body.canvas, 0, 0);

  /** Repaints only the lights that switched since the last frame. */
  function blink(ms) {
    for (const l of lights) {
      const on = l.isOn(ms);
      if (on === l.was) continue;
      l.was = on;
      row.pic.clearRect(l.x, l.y, l.w, l.h);
      row.pic.drawImage(body.canvas, l.x, l.y, l.w, l.h, l.x, l.y, l.w, l.h);
      if (l.glows) row.glow.clearRect(l.x - 1, l.y - 1, l.w + 2, l.h + 2);
      if (on && l.glows) lit(row, l.x, l.y, l.w, l.h, l.on);
      else if (on || l.off) fill(row.pic, l.x, l.y, l.w, l.h, on ? l.on : l.off);
    }
    return row;
  }
  return { par, base, blink };
}

/** Circuit traces with solder pads, buried in the ground. */
function traces(W, wires) {
  const ground = layer(W, 56);
  for (const { x, y, len, jog } of wires) {
    fill(ground.pic, x, y, len, 1, '#2d5a73');
    fill(ground.pic, x + len, y, 1, jog, '#2d5a73');
    lit(ground, x + len - 1, y + jog, 3, 3, '#3fb6a8aa');
    fill(ground.pic, x - 1, y - 1, 3, 3, '#3fb6a855');
  }
  return ground;
}

/** Everything above for a scene of W by H pixels. Wire heights are relative to the top of their group. */
export function createScene(W, H, still) {
  const groundWires = Array.from({ length: 24 }, (_, n) => (
    wire(n + 100, rnd(n + 70) * W, 7 + rnd(n + 80) * 30 | 0, 10 + rnd(n + 90) * 26, 3 + (rnd(n + 95) * 8 | 0))));
  return {
    stars: stars(W, H),
    clouds: Array.from({ length: 5 }, (_, n) => ({ x: rnd(n + 40) * W, y: rnd(n + 50) * H * 1.6, msPerPixel: 260 + n * 70, picture: cloud(n) })),
    racks: [['#3b3566', .55, 14, 30], ['#1f2150', .8, 10, 22]].map((look, seed) => racks(W, still, seed, look)),
    skyWires: Array.from({ length: 7 }, (_, n) => ({
      ...wire(n, rnd(n + 61) * W * .6, n * 11, 24 + rnd(n + 62) * W * .4, (rnd(n + 63) * 14 | 0) + 4), from: rnd(n + 77),
    })),
    groundWires,
    traces: traces(W, groundWires),
  };
}

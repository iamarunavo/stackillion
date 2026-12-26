import { cranePlace, drawDuck, HEIGHT as DUCK_H, isDecember, LEG, WIDTH as DUCK_W } from './duck.js';
import { RANKS, rankFor, recordDay, streak, best, lastDays, cleanHistory, rarity, crowdLine } from './stats.js';
import { riseFor, liftAt } from './rise.js';
import { createSound } from './sound.js';
const $ = id => document.getElementById(id);
const cv = $('c'), g = cv.getContext('2d');
const gv = $('glow'), gl = gv.getContext('2d');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const sound = createSound();
const COLORS = ['#e8685a', '#3fb6a8', '#f2b84b', '#8e7cc3', '#5b8fd9', '#e58fb0', '#7fbf6a'];
const SQUARES = ['⬛', '🟦', '🟪', '🟩', '🟨', '🟧', '🟥']; // missed, then common to rare
const RARITY = ['#666a85', '#5b8fd9', '#8e7cc3', '#7fbf6a', '#f2b84b', '#ee8a3c', '#e8685a'];
const TIERS = ['Miss', 'Boilerplate', 'Too clever', 'Stack Overflow', 'Side project', 'Legacy code', '1 in a stackillion']; // same order

const METRES_PER_POINT = 10; // Krillion's depth column is also 10 m a point
const metresText = n => `${Math.round(n).toLocaleString('en')} m`;
let metres = 0, shownMetres = 0, lastMetres = -1;
let W, H, S, blocks = [], bits = [], cam = 0, shake = 0, pan = null, rise = null, lift = 0, liftSpeed = 0;
let id, date, score = 0, left = null, deadline = 0, ticking = null, busy = false, total = 7, run = 0;
let stackNumber = 1, mood = { state: 'idle', until: 0 }, pulse = -1e9, flow = 0, lastMs = 0, view = null;
const HAT = isDecember() ? 'santa' : 'none'; // Ducky wears a Santa hat in December
const RANK_TIER = [1, 3, 4, 5, 6]; // each rank takes the colour of the block tier with the same name

function size() {
  S = innerWidth < 700 ? 3 : 4;
  W = cv.width = Math.ceil(innerWidth / S);
  H = cv.height = Math.ceil(innerHeight / S);
  gv.width = W;
  gv.height = H;
}
addEventListener('resize', size);
size();

const rnd = n => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
const mix = (a, b, k) => '#' + [1, 3, 5].map(j => Math.round(parseInt(a.substr(j, 2), 16) * (1 - k) + parseInt(b.substr(j, 2), 16) * k).toString(16).padStart(2, '0')).join('');
const R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x | 0, y | 0, w | 0, h | 0); };
const glowRect = (x, y, w, h, c, strength = 1) => {
  R(x, y, w, h, c);
  gl.globalAlpha = g.globalAlpha * strength;
  gl.fillStyle = c;
  const grow = w <= 3 && h <= 3 ? 1 : 0;
  gl.fillRect((x | 0) - grow, (y | 0) - grow, (w | 0) + 2 * grow, (h | 0) + 2 * grow);
};
function glowingDuck(x, y, scale, options) {
  drawDuck(g, x, y, scale, options);
  // Take the city lights behind Ducky out of the glow, or they shine through the body.
  gl.globalAlpha = 1;
  gl.globalCompositeOperation = 'destination-out';
  drawDuck(gl, x, y, scale, options);
  gl.globalCompositeOperation = 'source-over';
  gl.globalAlpha = .2;
  drawDuck(gl, x, y, scale, options);
}
// The crane carries Ducky above the tower and swings aside while an answer is handled, so the block has a clear drop.
let crane = null, card = { right: 0, bottom: 0 };
new ResizeObserver(() => { card = $('card').getBoundingClientRect(); }).observe($('card'));

function moveCrane(ms, top, bw) {
  const dt = crane ? ms - crane.ms : 1e9;
  const ease = (from, to, tau) => still || !crane ? to : from + (to - from) * (1 - Math.exp(-dt / tau));
  const aside = ease(crane?.aside, busy ? 1 : 0, busy ? 40 : 220);
  const place = cranePlace({
    width: W, top, blockWidth: bw, aside, sway: still ? 0 : Math.sin(ms / 700) * 10,
    card: { right: card.right / S, bottom: card.bottom / S },
  });
  crane = { ms, aside, x: place.x, y: ease(crane?.y, place.y, 90) };
}
const towerH = () => blocks.reduce((s, b) => s + b.h, 0);
const wait = ms => new Promise(r => setTimeout(r, ms));

function dust(y, width, rare) {
  if (still) return;
  const n = rare ? 60 : 20;
  for (let i = 0; i < n; i++) {
    bits.push({
      x: W / 2 + (Math.random() - .5) * width, y,
      vx: (Math.random() - .5) * (rare ? 3 : 1.6), vy: -Math.random() * (rare ? 3 : 1),
      life: 30 + Math.random() * 30, c: rare ? COLORS[i % COLORS.length] : '#f6ead0',
    });
  }
}

/** A short "+850 m" label that rises from the height readout. */
function pop(text) {
  if (still || $('dock').hidden) return;
  const r = $('height').getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'pop';
  el.textContent = text;
  el.style.left = r.left + r.width / 2 + 'px';
  el.style.top = r.top + 'px';
  document.body.append(el);
  setTimeout(() => el.remove(), 900);
}

/** A falling block: gravity, one small bounce, then it rests. */
function fall(b) {
  if (b.settled) return;
  b.v += .55;
  b.drop -= b.v;
  if (b.drop > 0) return;
  b.drop = 0;
  if (!b.hit) {
    b.hit = true;
    b.landed();
    pulse = performance.now();
    b.v = -2;
    shake = b.pts >= 70 ? 14 : 7;
    const climb = still ? null : riseFor(b.pts, H);
    if (climb) rise = { ...climb, start: performance.now(), from: shownMetres };
    sound.land(b.pts);
    dust(b.y + b.h, Math.min(64, W * .42), b.pts >= 70);
    if (b.pts) pop(`+${(b.pts * METRES_PER_POINT).toLocaleString('en')} m`);
    if (b.pts >= 70) { $('flash').classList.remove('flash'); void $('flash').offsetWidth; $('flash').classList.add('flash'); }
  } else b.settled = true;
}


// 3x5 pixel digits for the drifting binary "clouds".
const DIGIT = ['111101101101111', '010110010010111'];
function bit(x, y, d, c) {
  for (let i = 0; i < 15; i++) if (DIGIT[d][i] === '1') R(x + (i % 3), y + (i / 3 | 0), 1, 1, c);
}
const LED = ['#3fb6a8', '#7fbf6a', '#6fd8e8', '#f2b84b'];

// Wires are L-shaped: `len` across, then `jog` down. The static wire and its data packets share this geometry.
const skyWire = (n, cy) => ({ x: rnd(n + 61) * W * .6, y: cy + n * 11, len: 24 + rnd(n + 62) * W * .4, jog: (rnd(n + 63) * 14 | 0) + 4 });
const groundWire = (n, gy) => ({ x: rnd(n + 70) * W, y: gy + 7 + rnd(n + 80) * 30, len: 10 + rnd(n + 90) * 26, jog: 3 + (rnd(n + 95) * 8 | 0) });
const SPARK = ['#6fd8e8', '#6fd8e8', '#6fd8e8', '#f2b84b', '#e8685a'];
const TAIL = ['ff', 'cc', '99', '66', '44', '22'];

/** One or two glowing packets travelling along a wire, each with a fading tail. */
function packets(w, n) {
  if (still) return;
  const length = w.len + w.jog;
  for (let k = 0; k < 1 + (rnd(n + 5) > .55); k++) {
    const u = (flow / (2200 + rnd(n * 3 + k) * 2600) + rnd(n * 7 + k + 11)) % 1;
    const head = u * (length + 8), colour = SPARK[rnd(n * 13 + k) * SPARK.length | 0];
    for (let i = 0; i < TAIL.length; i++) {
      const d = head - i;
      if (d < 0 || d > length) continue;
      const x = d <= w.len ? w.x + d : w.x + w.len, y = d <= w.len ? w.y : w.y + (d - w.len);
      glowRect(x, y, i ? 1 : 2, i ? 1 : 2, colour + TAIL[i]);
    }
  }
}

function draw(ms) {
  flow += Math.min(64, ms - lastMs) * (ms - pulse < 1000 ? 3 : 1);
  lastMs = ms;
  const open = !$('dock').hidden;
  const dockTop = open ? $('dock').getBoundingClientRect().top : innerHeight;
  const ground = open ? Math.ceil(dockTop / S) - 8 : H - Math.max(34, H * .2 | 0);
  const follow = Math.max(0, towerH() - (ground - H * .36));
  if (pan) {
    // End of round: show the top, then travel down the whole tower.
    const k = Math.min(1, Math.max(0, (ms - pan.start - 600) / 1800));
    cam = pan.from * (1 - k * k * (3 - 2 * k));
  } else cam += still ? follow - cam : (follow - cam) * .07;
  const wasLift = lift;
  lift = rise ? liftAt(rise, ms - rise.start) : 0;
  liftSpeed = lift - wasLift;
  const camera = cam + lift;

  // Sky: dusk near the ground, space as the tower grows.
  const up = Math.min(1, camera / Math.max(90, H * .55));
  const stops = [['#2b2a5c', '#05061a'], ['#8a5a8c', '#10133a'], ['#e8907a', '#232a66'], ['#f7c98b', '#4a4f8f']];
  g.setTransform(1, 0, 0, 1, 0, 0);
  for (let n = 0; n < 16; n++) {
    const p = n / 15 * 3, j = Math.min(2, p | 0);
    R(0, n * H / 16, W, H / 16 + 1, mix(mix(stops[j][0], stops[j + 1][0], p - j), mix(stops[j][1], stops[j + 1][1], p - j), up));
  }
  gl.setTransform(1, 0, 0, 1, 0, 0);
  gl.clearRect(0, 0, W, H);
  if (shake > .5) {
    const sx = (Math.random() - .5) * shake / 2, sy = (Math.random() - .5) * shake / 2;
    g.setTransform(1, 0, 0, 1, sx, sy);
    gl.setTransform(1, 0, 0, 1, sx, sy);
    shake *= .85;
  }
  for (let n = 0; n < 90; n++) {
    const y = rnd(n + 9) * H * (.25 + up * .75);
    if (rnd(n + 3) < .2 + up) glowRect(rnd(n) * W, y, 1, 1, '#fff8e0', .8);
  }
  // Circuit-board grid replaces the moon: it fades in as the tower climbs into space.
  if (up > .05) {
    g.globalAlpha = .35 * up;
    const cy = ground - H * .5 + camera * .35;
    for (let n = 0; n < 7; n++) {
      const { x: x0, y, len, jog } = skyWire(n, cy);
      glowRect(x0, y, len, 1, '#3fb6a8', .8);
      glowRect(x0 + len, y, 1, jog, '#3fb6a8', .8);
      glowRect(x0 + len - 1, y + jog, 3, 3, '#6fd8e8', .8);
      glowRect(x0 - 2, y - 1, 3, 3, '#6fd8e8', .8);
    }
    g.globalAlpha = Math.min(1, up * 1.6);
    for (let n = 0; n < 7; n++) if (rnd(n + 77) < .35 + up * .65) packets(skyWire(n, cy), n);
    g.globalAlpha = 1;
  }
  // Binary clouds: rows of drifting 0s and 1s.
  for (let n = 0; n < 5; n++) {
    const x0 = (rnd(n + 40) * W + (still ? 0 : ms / (260 + n * 70))) % (W + 60) - 30;
    const y = (rnd(n + 50) * H * 1.6 + camera * .6) % (H * 1.2) - 20;
    for (let k = 0; k < 6; k++) bit(x0 + k * 5, y, rnd(n * 9 + k) < .5 ? 0 : 1, '#ffffff44');
  }
  // Server-rack towers, far then near. LEDs blink; static under reduced motion.
  [['#3b3566', .55, 14, 30], ['#1f2150', .8, 10, 22]].forEach(([c, par, w, h], layer) => {
    for (let x = 0, n = 0; x < W; x += w + 1, n++) {
      const bh = h + rnd(n + layer * 99) * h * 1.4, y = ground - bh + camera * par;
      R(x, y, w, bh + 4, c);
      for (let ry = y + 4; ry < y + bh; ry += 4) R(x + 1, ry, w - 2, 1, '#00000040');
      for (let ry = y + 3, k = 0; ry < y + bh - 3; ry += 4, k++) {
        const r = rnd(n * 31 + k * 7 + layer * 5);
        const on = still ? r < .7 : r < .45 || Math.sin(ms / (900 + r * 2600) + r * 40) > -.25;
        if (r < .8) (on ? glowRect : R)(x + 2, ry, 2, 2, on ? LED[(r * 40 | 0) % 4] : '#00000066');
        if (r > .3 && w > 10) R(x + w - 5, ry, 3, 1, on ? '#ffffff33' : '#ffffff14');
      }
      const roof = rnd(n + 7 + layer * 50);
      if (roof > .78) { // cell mast with a red beacon
        R(x + w / 2, y - 9, 1, 9, '#5a5a8a');
        if (still || Math.sin(ms / 900 + n) > 0) glowRect(x + w / 2 - 1, y - 11, 3, 2, '#e8685a');
      } else if (roof < .18) { // satellite dish
        R(x + 2, y - 4, 6, 1, '#8a8ab5');
        R(x + 3, y - 3, 4, 1, '#8a8ab5');
        R(x + 5, y - 2, 1, 2, '#5a5a8a');
      }
    }
  });
  const gy = ground + camera;
  R(-8, gy, W + 16, H, '#1d2140');
  glowRect(-8, gy, W + 16, 3, '#3fb6a8', .8);
  // PCB traces with solder pads in the ground.
  for (let n = 0; n < 24; n++) {
    const { x: px, y: py, len, jog } = groundWire(n, gy);
    R(px, py, len, 1, '#2d5a73');
    R(px + len, py, 1, jog, '#2d5a73');
    glowRect(px + len - 1, py + jog, 3, 3, '#3fb6a8aa');
    R(px - 1, py - 1, 3, 3, '#3fb6a855');
  }
  for (let n = 0; n < 24; n++) packets(groundWire(n, gy), n + 100);
  // A landing sends a pulse outward along the ground.
  const age = ms - pulse;
  if (!still && age < 1300) {
    const reach = age * .14;
    g.globalAlpha = 1 - age / 1300;
    glowRect(W / 2 + reach - 5, gy, 10, 3, '#d9fbff');
    glowRect(W / 2 - reach - 5, gy, 10, 3, '#d9fbff');
    for (let n = 0; n < 24; n++) {
      const w = groundWire(n, gy);
      if (Math.abs(Math.abs(w.x + w.len / 2 - W / 2) - reach) < 14) { glowRect(w.x, w.y, w.len, 1, '#aef3ff'); glowRect(w.x + w.len - 1, w.y + w.jog, 3, 3, '#ffffff'); }
    }
    g.globalAlpha = 1;
  }

  if (rise && rise.px >= 4) {
    const climbed = Math.min(1, Math.max(0, (ms - rise.start) / rise.ms)), strength = Math.min(1, rise.px / 40);
    g.globalAlpha = Math.sin(Math.PI * climbed) * strength;
    for (let y = gy % 16; y < H; y += 16) glowRect(0, y, Math.round((gy - y) / 16) % 4 ? 5 : 10, 1, '#6fd8e8', .8);
    g.globalAlpha = Math.min(1, Math.abs(liftSpeed) / 5) * strength * .8;
    for (let n = 0; n < 16; n++) glowRect(rnd(n * 5 + 3) * W, (rnd(n + 40) * H + camera * 1.6) % H, 1, 6 + Math.abs(liftSpeed) * 5, '#d9fbff', .8);
    g.globalAlpha = 1;
  }

  const bw = Math.min(64, W * .42 | 0), x = (W - bw) / 2 | 0;
  glowRect(x - 8, gy - 4, bw + 16, 4, '#f6ead0', .4);
  if (!$('title').hidden) {
    const scale = H < 190 ? 1 : 2; // short windows have no room for the big one under the title
    glowingDuck((W - DUCK_W * scale) / 2, gy - 4 - DUCK_H * scale, scale, { hat: HAT, ms, still });
  }
  let top = gy - 4;
  for (const b of blocks) {
    top -= b.h;
    b.y = top;
    fall(b);
    const y = top - b.drop;
    R(x - 1, y - 1, bw + 2, b.h + 1, '#161a33');
    if (b.pts) gl.clearRect(x - 1, y - 1, bw + 2, b.h + 1);
    (b.pts ? glowRect : R)(x, y, bw, b.h - 1, b.c, .35);
    (b.pts ? glowRect : R)(x, y, bw, 2, '#ffffff66', .8);
    R(x + bw - 6, y, 6, b.h - 1, '#00000033');
    for (let rx = x + 6; rx < x + bw - 10; rx += 7) R(rx, y + 4, 2, Math.max(0, b.h - 9), '#00000026');
    // Labels are HTML so long package names stay readable.
    const ty = (y + b.h / 2) * S;
    b.tag.hidden = !b.hit || ty > dockTop - 8 || ty < 0 || !$('end').hidden;
    b.tag.style.left = (innerWidth < 700 ? x * S + 6 : (x + bw + 4) * S) + 'px';
    b.tag.style.top = ty + 'px';
    if (b.hit && b.shown < b.pts) b.shown = still ? b.pts : Math.min(b.pts, b.shown + Math.max(1, b.pts / 30));
    const label = b.pts ? `${b.name} +${Math.round(b.shown)}` : b.name;
    if (b.tag.textContent !== label) b.tag.textContent = label;
  }

  // Height counts up only once a block has landed.
  metres = blocks.reduce((s, b) => s + (b.hit ? b.pts * METRES_PER_POINT : 0), 0);
  if (rise && ms - rise.start < rise.ms) {
    const left = 1 - Math.max(0, ms - rise.start) / rise.ms;
    shownMetres = rise.from + (metres - rise.from) * (1 - left ** 3);
  } else {
    rise = null;
    shownMetres = still || Math.abs(metres - shownMetres) < .5 ? metres : shownMetres + (metres - shownMetres) * .12;
  }
  if (Math.round(shownMetres) !== lastMetres) hud();

  bits = bits.filter(p => --p.life > 0);
  for (const p of bits) {
    p.x += p.vx; p.y += p.vy; p.vy += .07;
    glowRect(p.x, p.y, 2, 2, p.c);
  }
  if (open) {
    moveCrane(ms, Math.min(top, ground - 4), bw); // the crane stays put while the view climbs past the tower
    const hx = Math.round(crane.x), hy = Math.round(crane.y), half = 14;
    glowRect(hx, 0, 1, hy, '#f6ead0', .5);
    glowRect(hx - half, hy, half * 2, 2, '#f6ead0', .5);
    glowRect(hx - half, hy + 2, 2, LEG - 2, '#f6ead0', .5);
    glowRect(hx + half - 2, hy + 2, 2, LEG - 2, '#f6ead0', .5);
    // Ducky rides the crane hook and reacts to each answer.
    const state = ms < mood.until ? mood.state : left > 0 && left <= 5 && !busy ? 'worried' : 'idle';
    glowingDuck(hx - DUCK_W / 2, hy - DUCK_H, 1, { state, hat: HAT, ms, still });
  } else crane = null;
  if (view) drawEnd(ms);
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);

async function api(path, body) {
  const res = await fetch(`/api/${path}`, { method: 'POST', body: JSON.stringify(body ?? {}) });
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.reason ?? data.error), { limited: res.status === 429 });
  return data;
}

function hud() {
  $('time').textContent = left == null ? '' : left + 's';
  $('score').textContent = score + ' pts';
  lastMetres = Math.round(shownMetres);
  $('height').textContent = metresText(shownMetres);
}

function lock(on) {
  busy = on;
  $('drop').disabled = $('skip').disabled = on;
}

/** Swaps the input row for the Climb button, or back. */
function showClimb(on) {
  $('f').hidden = on;
  $('climb').hidden = !on;
  $(on ? 'climb' : 'a').focus();
}

function stopClock() { clearInterval(ticking); ticking = null; }

async function ask() {
  const mine = run;
  const p = await api('next', { id });
  if (mine !== run) return;
  if (p.done) return finish();
  total = p.total;
  $('num').textContent = `Prompt ${p.index + 1} of ${p.total}`;
  $('q').textContent = p.text;
  $('msg').textContent = '';
  $('a').value = '';
  lock(false);
  $('a').focus();
  deadline = Date.now() + p.remaining * 1000;
  const tick = () => {
    left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    hud();
    if (left === 0 && !busy) giveUp(OUT_OF_TIME);
  };
  tick();
  ticking = setInterval(tick, 250);
}

/** Adds a block above the tower. Resolves when it lands. */
function addBlock(name, pts) {
  const tag = document.createElement('div');
  tag.className = 'tag';
  tag.hidden = true;
  $('tags').append(tag);
  return new Promise(landed => blocks.push({
    name, pts, tag, shown: 0, c: pts ? COLORS[blocks.length % COLORS.length] : '#666a85',
    h: pts ? 10 + Math.round(pts * .34) : 4, y: 0,
    drop: still ? 0 : 90, v: 0, hit: false, settled: false, landed,
  }));
}

const TYPING_MS = 700;
let typedAt = -1e9;
$('a').oninput = () => { typedAt = performance.now(); };
/** A player cut off by the clock is often still typing, and a stray space would press Climb. */
async function typingStops() {
  while (performance.now() - typedAt < TYPING_MS) await wait(50);
}

const OUT_OF_TIME = 'Out of time.'; // the server's wording for a late answer too
const compact = n => new Intl.NumberFormat('en', { notation: 'compact' }).format(n);

/** Shows a prompt's result and, once the block lands, the Climb button. Resolves without waiting for the click. */
async function after(result, message, name, points) {
  const mine = run;
  stopClock();
  left = null;
  score += points;
  const timedOut = message === OUT_OF_TIME, landing = addBlock(name, points);
  mood = { state: points >= 72 ? 'cheer' : points ? 'idle' : 'sad', until: performance.now() + 2200 };
  $('msg').textContent = message;
  hud();
  await landing;
  if (timedOut) await typingStops();
  if (mine !== run) return;
  $('climb').textContent = result.done ? '▲ See your stack' : '▲ Climb';
  $('climb').onclick = e => {
    if (e.detail > 1) return; // the second half of a double click that began on Skip or Drop
    result.done ? finish() : climb();
  };
  showClimb(true);
}

async function climb() {
  $('a').value = '';
  showClimb(false); // before the request: iOS opens the keyboard only for a focus made inside the tap
  try {
    await ask();
  } catch (error) {
    fail(error);
    showClimb(true);
  }
}
$('climb').onkeydown = e => {
  if (e.repeat) e.preventDefault(); // Enter still held from submitting the answer
};

async function giveUp(message) {
  if (busy) return;
  lock(true);
  stopClock();
  try { await after(await api('skip', { id }), message, 'missed', 0); } catch (error) { fail(error); }
}

function fail(error) {
  stopClock();
  lock(false);
  $('msg').textContent = error.limited ? error.message : `Lost the game server (${error.message}). Reload to start again.`;
}

function reject(reason) {
  $('msg').textContent = reason;
  const f = $('f');
  f.classList.remove('shake');
  void f.offsetWidth;
  f.classList.add('shake');
}

$('f').onsubmit = async e => {
  e.preventDefault();
  const guess = $('a').value.trim();
  if (busy || !guess) return;
  lock(true);
  $('msg').textContent = 'Checking…';
  try {
    const r = await api('answer', { id, guess });
    if (r.skipped) return await after(r, r.reason, 'missed', 0);
    if (!r.correct) {
      lock(false);
      r.suggestion ? sound.suggest() : sound.wrong();
      reject(r.suggestion ? `Did you mean ${r.suggestion}? Press Enter to use it.` : r.reason);
      if (r.suggestion) $('a').value = r.suggestion;
      $('a').select();
      return;
    }
    const facts = [crowdLine(r)];
    if (r.downloads != null) facts.push(`${compact(r.downloads)} downloads a week.`);
    if (r.rarer) facts.push(`Rarer: ${r.rarer}.`);
    await after(r, facts.join(' '), r.name, r.points);
  } catch (error) {
    if (!error.limited) return fail(error);
    lock(false);
    reject(error.message);
  }
};
$('skip').onclick = e => { if (e.detail < 2) giveUp('Skipped.'); }; // a double click on Climb ends on Skip

function finish() {
  stopClock();
  $('dock').hidden = $('card').hidden = true;
  pan = { start: performance.now(), from: cam };
  const mine = run;
  setTimeout(() => {
    if (mine !== run) return;
    $('end').hidden = false;
    renderResult();
    sound.end(rankFor(score).index, still ? 0 : 1.1);
    $('end').scrollTop = 0;
    $('copy').focus();
  }, still ? 0 : 2600);
}

// ---- Result screen -------------------------------------------------------------------------------------------
const HISTORY_KEY = 'stackillion.history';
const PLAYER_KEY = 'stackillion.player';
/** A random id kept in this browser, so only its first round of the day adds to player counts. */
function playerId() {
  try {
    let player = localStorage.getItem(PLAYER_KEY);
    // randomUUID exists only on HTTPS and localhost.
    if (!player) localStorage.setItem(PLAYER_KEY, player = crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
    return player;
  } catch {
    return undefined;
  }
}
function loadHistory() {
  try { return cleanHistory(JSON.parse(localStorage.getItem(HISTORY_KEY))); } catch { return {}; }
}
function saveHistory(history) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history)); } catch { /* private mode: the screen still works */ }
}

const rect = (ctx, x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x | 0, y | 0, w | 0, h | 0); };
const ease = k => 1 - (1 - Math.min(1, Math.max(0, k))) ** 3;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/** The small charts use whole-number pixel scales and fill the panel's width (`chartW` logical pixels). */
let chartW = 96;
function fitCharts() {
  const k = innerWidth < 700 ? 3 : 4;
  chartW = Math.floor(($('end').clientWidth - 36) / k);
  for (const [id, h] of [['racks', 30], ['hist', 26]]) {
    const c = $(id);
    c.width = chartW; c.height = h;
    c.style.width = chartW * k + 'px'; c.style.height = h * k + 'px';
  }
}
addEventListener('resize', () => { if (view) fitCharts(); });

/** Fills the result panel from the finished round and the player's saved history. */
function renderResult() {
  const rank = rankFor(score);
  const history = recordDay(loadHistory(), date, score);
  saveHistory(history);
  const colour = RARITY[RANK_TIER[rank.index]];

  $('when').textContent = `Stack #${stackNumber} · ${date}`;
  $('rank').textContent = rank.name;
  $('rank').style.color = colour;
  $('verdict').textContent = score ? rank.verdict : 'Nothing landed this time. Tomorrow is a fresh stack.';
  $('total').textContent = `${score} pts · ${metresText(score * METRES_PER_POINT)}`;

  $('log').textContent = '';
  for (const b of blocks) {
    const tier = rarity(b.pts), li = el('li');
    const chip = el('i', 'chip'); chip.style.background = RARITY[tier];
    li.append(chip, el('span', 'nm', b.pts ? b.name : 'Missed'), el('span', 'dim', TIERS[tier]), el('b', null, b.pts ? '+' + b.pts : '0'));
    li.title = b.name;
    $('log').append(li);
  }

  $('ladder').textContent = '';
  RANKS.forEach((r, i) => {
    const li = el('li', i === rank.index ? 'on' : ''), chip = el('i', 'chip');
    chip.style.background = RARITY[RANK_TIER[i]];
    li.style.setProperty('--rank', RARITY[RANK_TIER[i]]);
    const top = RANKS[i + 1] ? RANKS[i + 1].min - 1 : null;
    const band = top == null ? `${r.min}+` : `${r.min}–${top}`;
    li.append(chip, el('span', 'nm', r.name), el('span', 'dim', i === rank.index ? `${band} · you` : band));
    if (i === rank.index) li.setAttribute('aria-current', 'true');
    $('ladder').append(li);
  });

  const days = lastDays(history, date, 14), played = Object.keys(history).length, inARow = streak(history, date);
  $('histNote').textContent = played < 2
    ? 'This is the first day on your skyline. Come back tomorrow and it starts to grow.'
    : `Best ${best(history)} pts · ${inARow} day${inARow === 1 ? '' : 's'} in a row · ${played} days played`;

  fitCharts();
  $('share').hidden = !navigator.share;
  const state = !score ? 'sad' : rank.index >= 2 ? 'cheer' : 'idle';
  view = { at: performance.now(), rank, state, hat: rank.hat === 'none' ? HAT : rank.hat, days };
  if (!still && rank.index >= 2) dust(H * .55, W * .5, true);
}

/** One frame of the result panel: Ducky, the racks booting up, the score counting up and the history towers. */
function drawEnd(ms) {
  const t = still ? 1e9 : ms - view.at;
  const shown = Math.round(score * ease((t - 200) / 1100));
  const line = `${shown} pts · ${metresText(shown * METRES_PER_POINT)}`;
  if ($('total').textContent !== line) $('total').textContent = line;

  const m = $('mini').getContext('2d');
  m.clearRect(0, 0, DUCK_W, DUCK_H + 4);
  drawDuck(m, 0, 4, 1, { state: view.state, hat: view.hat, ms, still });

  const r = $('racks').getContext('2d');
  r.clearRect(0, 0, chartW, 30);
  blocks.forEach((b, i) => {
    const full = b.pts ? 4 + Math.round(b.pts * .24) : 3;
    const h = Math.max(b.pts ? 1 : 3, Math.round(full * ease((t - 300 - i * 140) / 450)));
    const x = Math.round(i * (chartW - 10) / 6), y = 29 - h, tone = RARITY[rarity(b.pts)];
    rect(r, x, y, 10, h, b.pts ? mix(tone, '#10132b', .62) : '#2b2e4d');
    if (!b.pts) return;
    rect(r, x, y, 10, 1, tone);
    for (let ry = y + 3, n = 0; ry < 28; ry += 3, n++) {
      const q = rnd(i * 17 + n);
      const on = still || Math.sin(ms / (220 + q * 600) + q * 40) > -.3;
      rect(r, x + 2, ry, 2, 1, on ? tone : '#00000066');
      if (q > .4) rect(r, x + 6, ry, 3, 1, on ? '#ffffff33' : '#ffffff14');
    }
  });
  rect(r, 0, 29, chartW, 1, '#3fb6a8');

  const hc = $('hist').getContext('2d');
  hc.clearRect(0, 0, chartW, 26);
  view.days.forEach((d, i) => {
    const x = Math.round(i * (chartW - 5) / 13);
    if (d.score == null) { rect(hc, x, 23, 5, 1, '#f6ead033'); return; }
    const h = Math.max(2, Math.round(d.score / 700 * 21 * ease((t - 900 - i * 40) / 400)));
    const tone = RARITY[RANK_TIER[rankFor(d.score).index]];
    rect(hc, x, 24 - h, 5, h, mix(tone, '#10132b', .45));
    rect(hc, x, 24 - h, 5, 1, tone);
  });
  rect(hc, 0, 24, chartW, 1, '#3fb6a8');
  rect(hc, chartW - 5, 25, 5, 1, '#f6ead0');
}

async function begin() {
  sound.start();
  run++;
  stopClock();
  for (const b of blocks) b.tag.remove();
  blocks = []; bits = []; score = 0; left = null; pan = null; cam = 0; rise = null; lift = 0; metres = shownMetres = 0; view = null;
  mood = { state: 'idle', until: 0 };
  $('title').hidden = $('start').hidden = $('end').hidden = true;
  $('card').hidden = $('dock').hidden = false;
  showClimb(false);
  $('copied').textContent = '';
  lock(true);
  try {
    ({ id, date, number: stackNumber } = await api('start', { player: playerId() }));
    await ask();
  } catch (error) { fail(error); }
}
$('start').onclick = begin;
$('again').onclick = begin;
$('sound').setAttribute('aria-pressed', sound.on);
$('sound').onclick = () => {
  $('sound').setAttribute('aria-pressed', sound.toggle());
  if ($('dock').hidden) return;
  if (!$('climb').hidden) $('climb').focus();
  else if (!busy) $('a').focus();
};

const shareText = () => `Stackillion #${stackNumber} · ${date}\n${blocks.map(b => SQUARES[rarity(b.pts)]).join('')}\n${score} pts · ${metresText(score * METRES_PER_POINT)} · ${rankFor(score).name}`;
$('share').onclick = () => navigator.share({ text: shareText() }).catch(() => {});
$('copy').onclick = async () => {
  const text = shareText();
  try {
    await navigator.clipboard.writeText(text);
    $('copied').textContent = 'Copied.';
  } catch {
    $('copied').textContent = text;
  }
};

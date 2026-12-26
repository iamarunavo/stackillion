import { drawDuck, duckPlace, HEIGHT as DUCK_H, isDecember, WIDTH as DUCK_W } from './duck.js';
import { RANKS, rankFor, recordDay, streak, best, lastDays, cleanHistory, rarity, crowdLine, untilNext } from './stats.js';
import { dayAt } from './day.js';
import { riseFor, liftAt } from './rise.js';
import { FRAME_MS, dropAt, approach, dustAt } from './motion.js';
import { rnd, createScene } from './scene.js';
import { createSound } from './sound.js';
const $ = id => document.getElementById(id);
const cv = $('c'), g = cv.getContext('2d');
// The scene paints its lights on `gl`, and `bloom` shows them blurred. Blurring the small canvas costs about half as much
// as the CSS blur of the whole screen, which stays for browsers without canvas filters (Safari).
const bloom = $('glow').getContext('2d'), smallBlur = 'filter' in bloom;
const gl = smallBlur ? document.createElement('canvas').getContext('2d') : bloom;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const sound = createSound();
const COLORS = ['#e8685a', '#3fb6a8', '#f2b84b', '#8e7cc3', '#5b8fd9', '#e58fb0', '#7fbf6a'];
const SQUARES = ['⬛', '🟦', '🟪', '🟩', '🟨', '🟧', '🟥']; // missed, then common to rare
const RARITY = ['#666a85', '#5b8fd9', '#8e7cc3', '#7fbf6a', '#f2b84b', '#ee8a3c', '#e8685a'];
const TIERS = ['Miss', 'Boilerplate', 'Too clever', 'Stack Overflow', 'Side project', 'Legacy code', '1 in a stackillion']; // same order

const METRES_PER_POINT = 10; // Krillion's depth column is also 10 m a point
const metresText = n => `${Math.round(n).toLocaleString('en')} m`;
let metres = 0, shownMetres = 0, lastMetres = -1;
let W, H, S, wide, scene, dockTop = 0, blocks = [], bits = [], cam = 0, shake = 0, pan = null, rise = null, lift = 0, liftSpeed = 0;
let id, date, score = 0, left = null, deadline = 0, ticking = null, busy = false, total = 7, run = 0;
let stackNumber = 1, mood = { state: 'idle', until: 0 }, pulse = -1e9, flow = 0, lastMs = 0, clock = 0, view = null;
const HAT = isDecember() ? 'santa' : 'none'; // Ducky wears a Santa hat in December
const RANK_TIER = [1, 3, 4, 5, 6]; // each rank takes the colour of the block tier with the same name

function size() {
  S = innerWidth < 700 ? 3 : 4;
  W = cv.width = Math.ceil(innerWidth / S);
  H = cv.height = Math.ceil(innerHeight / S);
  for (const c of [gl.canvas, bloom.canvas]) { c.width = W; c.height = H; }
  if (smallBlur) {
    const glow = getComputedStyle(document.documentElement).getPropertyValue('--glow');
    bloom.filter = `blur(${5 * glow / S}px) brightness(1.3) saturate(1.3)`;
    bloom.canvas.style.filter = 'none';
  }
  g.imageSmoothingEnabled = gl.imageSmoothingEnabled = false; // resizing a canvas resets this
  wide = innerWidth >= 700;
  scene = createScene(W, H, still);
  dockTop = $('dock').getBoundingClientRect().top;
}
addEventListener('resize', size);
size();
// Measured only when the dock appears or changes height, because reading it in draw() forces a layout every frame.
new ResizeObserver(() => { dockTop = $('dock').getBoundingClientRect().top; }).observe($('dock'));

let card = { left: 0, top: 0, right: 0, bottom: 0 }; // where the prompt card rests, in CSS pixels
/** Keeps the centred card above the dock and records its place. Offsets ignore the slide in setCard. */
function placeCard() {
  const el = $('card'), viewTop = visibleArea()?.offsetTop ?? 0;
  el.style.setProperty('--card-room', `${dockTop - 12 - el.offsetHeight - viewTop}px`);
  card = { left: el.offsetLeft, top: el.offsetTop, right: el.offsetLeft + el.offsetWidth, bottom: el.offsetTop + el.offsetHeight };
}

/** The part of the page above a phone keyboard, or null when it is unknown or the player has pinched to zoom. */
function visibleArea() {
  const area = window.visualViewport;
  return area && !(area.scale > 1.01) ? area : null;
}
// iOS slides the page under its keyboard instead of resizing it, so the layout has to follow the visible part.
function followView() {
  const area = visibleArea(), root = document.documentElement;
  if (area) {
    root.style.setProperty('--view-top', `${area.offsetTop}px`);
    root.style.setProperty('--view-height', `${area.height}px`);
  } else for (const name of ['--view-top', '--view-height']) root.style.removeProperty(name);
  root.classList.toggle('short', (area?.height ?? innerHeight) < 540);
  placeCard();
}
for (const type of ['resize', 'scroll']) window.visualViewport?.addEventListener(type, followView);
addEventListener('resize', followView);
followView();
const cardSizes = new ResizeObserver(placeCard);
for (const id of ['card', 'dock']) cardSizes.observe($(id));

/** Moves the prompt to the slim bar at the top, or back to the centre. */
function setCard(up) {
  const el = $('card'), from = el.getBoundingClientRect(); // read mid-slide too, so a quick second move starts where it is
  const moved = el.classList.contains('up') !== up;
  el.classList.toggle('up', up);
  placeCard();
  if (still || !moved || !from.width) return;
  sliding?.cancel();
  sliding = el.animate([{ transform: `translateY(${from.top - card.top}px)` }, { transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.16,1,.3,1)' });
}
let sliding = null;

const mix = (a, b, k) => '#' + [1, 3, 5].map(j => Math.round(parseInt(a.substr(j, 2), 16) * (1 - k) + parseInt(b.substr(j, 2), 16) * k).toString(16).padStart(2, '0')).join('');
const R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x | 0, y | 0, w | 0, h | 0); };
const glowRect = (x, y, w, h, c, strength = 1) => {
  R(x, y, w, h, c);
  gl.globalAlpha = g.globalAlpha * strength;
  gl.fillStyle = c;
  const grow = w <= 3 && h <= 3 ? 1 : 0;
  gl.fillRect((x | 0) - grow, (y | 0) - grow, (w | 0) + 2 * grow, (h | 0) + 2 * grow);
};
const copyLayer = (l, x, y) => {
  g.drawImage(l.pic.canvas, x, y);
  gl.globalAlpha = 1;
  gl.drawImage(l.glow.canvas, x, y);
};
function glowingDuck(x, y, scale, options, opacity = 1) {
  g.globalAlpha = opacity;
  drawDuck(g, x, y, scale, options);
  g.globalAlpha = 1;
  // Take the city lights behind Ducky out of the glow, or they shine through the body.
  gl.globalAlpha = opacity;
  gl.globalCompositeOperation = 'destination-out';
  drawDuck(gl, x, y, scale, options);
  gl.globalCompositeOperation = 'source-over';
  gl.globalAlpha = .2 * opacity;
  drawDuck(gl, x, y, scale, options);
}
let duck = null;

const DUCK_FADE_MS = 200;
/** Ducky floats beside the tower, eases to a new height when the prompt card moves, and reacts to each answer. */
function floatDuck(ms, blockWidth, frames) {
  const place = duckPlace({
    width: W, blockWidth, dockTop: dockTop / S, ms, still, climb: lift,
    card: { left: card.left / S, top: card.top / S, right: card.right / S, bottom: card.bottom / S },
  });
  if (!place) return duck = null;
  const y = still || !duck ? place.y : approach(duck.y, place.y, .17, frames, .1);
  duck = { x: place.x, y, since: duck?.since ?? ms };
  const state = ms < mood.until ? mood.state : left > 0 && left <= 5 && !busy ? 'worried' : 'idle';
  glowingDuck(duck.x, duck.y, 1, { state, hat: HAT, ms, still }, still ? 1 : Math.min(1, (ms - duck.since) / DUCK_FADE_MS));
}
const towerH = () => blocks.reduce((s, b) => s + b.h, 0);
const wait = ms => new Promise(r => setTimeout(r, ms));

function dust(y, width, rare) {
  if (still) return;
  const n = rare ? 60 : 20;
  for (let i = 0; i < n; i++) {
    bits.push({
      x: W / 2 + (Math.random() - .5) * width, y, born: clock,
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
  const { drop, hit } = still ? { drop: 0, hit: true } : dropAt((clock - b.start) / FRAME_MS);
  b.drop = drop;
  if (!hit || b.hit) return;
  b.hit = true;
  b.landed();
  pulse = performance.now();
  shake = b.pts >= 70 ? 14 : 7;
  const climb = still ? null : riseFor(b.pts, H);
  if (climb) rise = { ...climb, start: performance.now(), from: shownMetres };
  sound.land(b.pts);
  dust(b.y + b.h, Math.min(64, W * .42), b.pts >= 70);
  if (b.pts) pop(`+${(b.pts * METRES_PER_POINT).toLocaleString('en')} m`);
  if (b.pts >= 70) { $('flash').classList.remove('flash'); void $('flash').offsetWidth; $('flash').classList.add('flash'); }
}


const TAIL = ['ff', 'cc', '99', '66', '44', '22'];

/** The glowing packets travelling along a wire, each with a fading tail. `top` is where the wire's group starts. */
function packets(w, top) {
  if (still) return;
  const length = w.len + w.jog, wy = top + w.y;
  if (wy > H) return;
  for (const { period, phase, colour } of w.packets) {
    const head = (flow / period + phase) % 1 * (length + 8);
    for (let i = 0; i < TAIL.length; i++) {
      const d = head - i;
      if (d < 0 || d > length) continue;
      const x = d <= w.len ? w.x + d : w.x + w.len, y = d <= w.len ? wy : wy + (d - w.len);
      glowRect(x, y, i ? 1 : 2, i ? 1 : 2, colour + TAIL[i]);
    }
  }
}

const DUSK = [['#2b2a5c', '#05061a'], ['#8a5a8c', '#10133a'], ['#e8907a', '#232a66'], ['#f7c98b', '#4a4f8f']];
let bands = [], bandsUp = -1;
/** The 16 sky colours, from dusk near the ground (0) to space (1). */
function skyBands(up) {
  if (up === bandsUp) return bands;
  bandsUp = up;
  return bands = Array.from({ length: 16 }, (_, n) => {
    const p = n / 15 * 3, j = Math.min(2, p | 0);
    return mix(mix(DUSK[j][0], DUSK[j + 1][0], p - j), mix(DUSK[j][1], DUSK[j + 1][1], p - j), up);
  });
}

function draw(ms) {
  const step = Math.min(64, ms - lastMs), frames = step / FRAME_MS; // capped, so a hidden tab resumes where it stopped
  clock += step;
  flow += step * (ms - pulse < 1000 ? 3 : 1);
  lastMs = ms;
  const open = !$('dock').hidden;
  const ground = open ? Math.ceil(dockTop / S) - 8 : H - Math.max(34, H * .2 | 0);
  const follow = Math.max(0, towerH() - (ground - H * .36));
  if (pan) {
    // End of round: show the top, then travel down the whole tower.
    const k = Math.min(1, Math.max(0, (ms - pan.start - 600) / 1800));
    cam = pan.from * (1 - k * k * (3 - 2 * k));
  } else cam = still ? follow : approach(cam, follow, .07, frames, .05);
  const wasLift = lift;
  lift = rise ? liftAt(rise, ms - rise.start) : 0;
  if (frames) liftSpeed = (lift - wasLift) / frames;
  const camera = cam + lift;

  const up = Math.round(Math.min(1, camera / Math.max(90, H * .55)) * 256) / 256; // steps too fine to see, so the sky repaints less
  g.setTransform(1, 0, 0, 1, 0, 0);
  skyBands(up).forEach((c, n) => R(0, n * H / 16, W, H / 16 + 1, c));
  gl.setTransform(1, 0, 0, 1, 0, 0);
  gl.clearRect(0, 0, W, H);
  if (shake > .5) {
    const beat = clock / FRAME_MS | 0;
    const sx = (rnd(beat) - .5) * shake / 2, sy = (rnd(beat + .5) - .5) * shake / 2;
    g.setTransform(1, 0, 0, 1, sx, sy);
    gl.setTransform(1, 0, 0, 1, sx, sy);
    shake *= .85 ** frames;
  }
  copyLayer(scene.stars(up), 0, 0);
  // Circuit-board grid replaces the moon: it fades in as the tower climbs into space.
  if (up > .05) {
    g.globalAlpha = .35 * up;
    const cy = ground - H * .5 + camera * .35;
    for (const { x: x0, y: wy, len, jog } of scene.skyWires) {
      const y = cy + wy;
      glowRect(x0, y, len, 1, '#3fb6a8', .8);
      glowRect(x0 + len, y, 1, jog, '#3fb6a8', .8);
      glowRect(x0 + len - 1, y + jog, 3, 3, '#6fd8e8', .8);
      glowRect(x0 - 2, y - 1, 3, 3, '#6fd8e8', .8);
    }
    g.globalAlpha = Math.min(1, up * 1.6);
    for (const w of scene.skyWires) if (w.from < .35 + up * .65) packets(w, cy);
    g.globalAlpha = 1;
  }
  // Binary clouds: rows of drifting 0s and 1s.
  for (const c of scene.clouds) {
    const x = (c.x + (still ? 0 : ms / c.msPerPixel)) % (W + 60) - 30;
    g.drawImage(c.picture, x | 0, (c.y + camera * .6) % (H * 1.2) - 20 | 0);
  }
  // Server-rack towers, far then near. LEDs blink; static under reduced motion.
  for (const row of scene.racks) copyLayer(row.blink(ms), 0, Math.round(ground + camera * row.par) - row.base);
  const gy = ground + camera, gy0 = gy | 0;
  R(-8, gy, W + 16, H, '#1d2140');
  glowRect(-8, gy, W + 16, 3, '#3fb6a8', .8);
  // PCB traces with solder pads in the ground.
  if (gy < H) {
    copyLayer(scene.traces, 0, gy0);
    for (const w of scene.groundWires) packets(w, gy0);
  }
  // A landing sends a pulse outward along the ground.
  const age = ms - pulse;
  if (!still && age < 1300) {
    const reach = age * .14;
    g.globalAlpha = 1 - age / 1300;
    glowRect(W / 2 + reach - 5, gy, 10, 3, '#d9fbff');
    glowRect(W / 2 - reach - 5, gy, 10, 3, '#d9fbff');
    for (const w of scene.groundWires) {
      if (Math.abs(Math.abs(w.x + w.len / 2 - W / 2) - reach) < 14) { glowRect(w.x, gy0 + w.y, w.len, 1, '#aef3ff'); glowRect(w.x + w.len - 1, gy0 + w.y + w.jog, 3, 3, '#ffffff'); }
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
  if (open) floatDuck(ms, bw, frames); // before the blocks, so a falling one passes in front of him
  else duck = null;
  let top = gy - 4, misses = 0;
  for (const [i, b] of blocks.entries()) {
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
    // Labels are HTML so long package names stay readable. A missed block is thinner than its label, so misses in a row share the top one's.
    const ty = (y + b.h / 2) * S, above = blocks[i + 1];
    misses = b.pts ? 0 : misses + 1;
    const hidden = !b.hit || (!b.pts && above?.hit && !above.pts) || ty > dockTop - 8 || ty < 0 || !$('end').hidden;
    if (b.tag.hidden !== hidden) b.tag.hidden = hidden;
    if (!hidden) {
      const place = `translate(${wide ? (x + bw + 4) * S : x * S + 6}px,${ty}px) translateY(-50%)`;
      if (b.place !== place) b.tag.style.transform = b.place = place;
    }
    if (b.hit && b.shown < b.pts) b.shown = still ? b.pts : Math.min(b.pts, b.shown + Math.max(1, b.pts / 30) * frames);
    const label = b.pts ? `${b.name} +${Math.round(b.shown)}` : misses > 1 ? `${b.name} ×${misses}` : b.name;
    if (b.label !== label) b.tag.textContent = b.label = label;
  }

  // Height counts up only once a block has landed.
  metres = blocks.reduce((s, b) => s + (b.hit ? b.pts * METRES_PER_POINT : 0), 0);
  if (rise && ms - rise.start < rise.ms) {
    const left = 1 - Math.max(0, ms - rise.start) / rise.ms;
    shownMetres = rise.from + (metres - rise.from) * (1 - left ** 3);
  } else {
    rise = null;
    shownMetres = still ? metres : approach(shownMetres, metres, .12, frames, .5);
  }
  if (Math.round(shownMetres) !== lastMetres) hud();

  const aged = p => (clock - p.born) / FRAME_MS;
  if (bits.length) bits = bits.filter(p => aged(p) < p.life);
  for (const p of bits) {
    const { x, y } = dustAt(p, aged(p));
    glowRect(x, y, 2, 2, p.c);
  }
  if (smallBlur) {
    bloom.clearRect(0, 0, W, H);
    bloom.drawImage(gl.canvas, 0, 0);
  }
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

/** Writes only a change: replacing text, even with the same text, costs a layout. */
function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

function hud() {
  setText($('time'), left == null ? '' : left + 's');
  setText($('score'), score + ' pts');
  lastMetres = Math.round(shownMetres);
  setText($('height'), metresText(shownMetres));
}

function lock(on) {
  busy = on;
  $('drop').disabled = $('skip').disabled = on;
}

/** Fades new content in while it slides up a little. It can be used and focused from the first frame. */
function enter(...elements) {
  if (still) return;
  for (const el of elements) el.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: 'cubic-bezier(.16,1,.3,1)' });
}

/** Swaps the input row for the Climb button, or back. */
function showClimb(on) {
  $('f').hidden = on;
  $('climb').hidden = !on;
  $(on ? 'climb' : 'a').focus();
  enter($(on ? 'climb' : 'f'));
}

function stopClock() { clearInterval(ticking); ticking = null; }

async function ask() {
  const mine = run;
  const p = await api('next', { id });
  if (mine !== run) return;
  if (p.done) return finish();
  total = p.total;
  $('num').replaceChildren(el('span', null, 'Prompt '), `${p.index + 1} of ${p.total}`);
  $('q').textContent = p.text;
  $('card').hidden = false;
  setCard(false);
  enter($('num'), $('q'));
  $('msg').textContent = '';
  $('a').value = '';
  lock(false);
  $('a').focus();
  rejected = '';
  deadline = Date.now() + p.remaining * 1000;
  const tick = () => {
    left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    hud();
    if (left === 0 && !busy) timeUp();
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
    start: clock, drop: 0, hit: false, landed,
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
const clockEnded = () => Date.now() >= deadline;
const compact = n => new Intl.NumberFormat('en', { notation: 'compact' }).format(n);

/** Shows a prompt's result and, once the block lands, the Climb button. Resolves without waiting for the click. */
async function after(result, message, name, points) {
  const mine = run;
  stopClock();
  setCard(true);
  left = null;
  score += points;
  const timedOut = clockEnded(), landing = addBlock(name, points);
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
  $('msg').textContent = error.limited ? error.message : `Lost the game server (${error.message}). Reload to carry on.`;
}

function reject(reason) {
  $('msg').textContent = reason;
  const f = $('f');
  f.classList.remove('shake');
  void f.offsetWidth;
  f.classList.add('shake');
}

let rejected = '';
async function submit(guess) {
  lock(true);
  $('msg').textContent = 'Checking…';
  try {
    const r = await api('answer', { id, guess });
    if (r.skipped) return await after(r, r.reason, 'missed', 0);
    if (!r.correct) {
      lock(false);
      if (clockEnded()) return await giveUp(OUT_OF_TIME);
      rejected = guess;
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
    const ended = clockEnded();
    if (!ended && !error.limited) return fail(error);
    lock(false);
    if (ended) return giveUp(OUT_OF_TIME);
    reject(error.message);
  }
}

function timeUp() {
  const guess = $('a').value.trim();
  if (guess && guess !== rejected) submit(guess);
  else giveUp(OUT_OF_TIME);
}

$('f').onsubmit = e => {
  e.preventDefault();
  const guess = $('a').value.trim();
  if (!busy && guess) submit(guess);
};
$('skip').onclick = e => { if (e.detail < 2) giveUp('Skipped.'); }; // a double click on Climb ends on Skip

/** Ends the round. A round that was already finished goes straight to its result, with no sound. */
function finish(seen = false) {
  stopClock();
  $('dock').hidden = $('card').hidden = true;
  pan = { start: performance.now(), from: cam };
  const mine = run;
  setTimeout(() => {
    if (mine !== run) return;
    $('end').hidden = false;
    renderResult();
    if (!seen) sound.end(rankFor(score).index, still ? 0 : 1.1);
    $('end').scrollTop = 0;
    $('copy').focus();
  }, still || seen ? 0 : 2600);
}

// ---- Result screen -------------------------------------------------------------------------------------------
const HISTORY_KEY = 'stackillion.history';
const PLAYER_KEY = 'stackillion.player';
const STARTED_KEY = 'stackillion.started'; // the date of the last round started here
/** A random id kept in this browser, so the server can find its round of the day. */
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

  showNextStack();
  countdown = setInterval(showNextStack, 1000);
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

/** Puts back the blocks of a round this player already started. */
function rebuild(results) {
  for (const { name, points } of results) {
    addBlock(name ?? 'missed', points);
    Object.assign(blocks.at(-1), { hit: true, shown: points, start: -1e9 });
    score += points;
  }
  shownMetres = score * METRES_PER_POINT;
}

let countdown = null;
function showNextStack() {
  const wait = untilNext(date, Date.now());
  setText($('nextStack'), wait ? `Next stack in ${wait}` : "Today's stack is ready.");
  $('again').hidden = wait != null;
}

let finishedToday = false;
/** The start button says what a click will do: this browser may have today's round open or finished. */
function labelStart() {
  const today = dayAt(Date.now());
  let started;
  try { started = localStorage.getItem(STARTED_KEY); } catch {}
  finishedToday = loadHistory()[today] != null;
  if (finishedToday) $('start').textContent = "▲ See today's stack";
  else if (started === today) $('start').textContent = '▲ Carry on';
}
labelStart();

async function begin() {
  if (!finishedToday) sound.start();
  finishedToday = false; // the next click starts a new day's round
  clearInterval(countdown);
  run++;
  stopClock();
  for (const b of blocks) b.tag.remove();
  blocks = []; bits = []; score = 0; left = null; pan = null; cam = 0; rise = null; lift = 0; metres = shownMetres = 0; view = null;
  mood = { state: 'idle', until: 0 };
  $('title').hidden = $('start').hidden = $('end').hidden = true;
  $('dock').hidden = false;
  showClimb(false);
  $('copied').textContent = '';
  lock(true);
  try {
    let results;
    ({ id, date, number: stackNumber, results } = await api('start', { player: playerId() }));
    try { localStorage.setItem(STARTED_KEY, date); } catch {}
    rebuild(results);
    if (results.length === total) return finish(true);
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

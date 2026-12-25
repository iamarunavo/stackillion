// Every game sound, made in code with Web Audio: the machine sounds, column B, of the throwaway sound board.
// To hear the board: git show b1cbe0e:public/sound-board.prototype.html (branch chore/sound-board-prototype).
import { rarity } from './stats.js';

export const SOUND_KEY = 'stackillion.sound';
const VOLUME = .5;
const JOKE = 'joke';
const hz = m => 440 * 2 ** ((m - 69) / 12);
// The sound tier for each rarity() level. A miss, level 0, plays the power-down instead.
const SOUND_TIER = [1, 1, JOKE, 2, 3, 4, 5];
const tierOf = pts => SOUND_TIER[rarity(pts)];
const clicks = seconds => seconds > 0 ? Math.max(4, Math.round(seconds * 16)) : 0;

// Reading localStorage itself throws when the browser blocks site data.
function browserStorage() {
  try { return globalThis.localStorage; } catch { return undefined; }
}

/**
 * The game's sounds. Sound starts on unless `storage` holds 'off', and toggle() saves the choice.
 * Browsers keep audio off until the player clicks, so the first sound and toggle() belong in click handlers.
 * Without Web Audio the game is silent, and if storage throws the choice lasts for the visit. Neither case throws.
 */
export function createSound({ makeContext = () => new AudioContext(), storage = browserStorage() } = {}) {
  let on = true, machine, lastSecond;
  try { on = storage.getItem(SOUND_KEY) !== 'off'; } catch {}

  // Built at the first sound, so inside the click that browsers require; null when there is no audio.
  function wake() {
    if (machine === undefined) {
      try { machine = makeMachine(makeContext()); } catch { machine = null; }
    }
    if (machine?.context.state === 'suspended') machine.context.resume();
    return machine;
  }
  const play = sound => { if (on) { const m = wake(); if (m) sound(m); } };

  return {
    get on() { return on; },
    toggle() {
      on = !on;
      try { storage.setItem(SOUND_KEY, on ? 'on' : 'off'); } catch {}
      if (on) wake();
      machine?.volume(on);
      return on;
    },
    start: () => play(m => m.start()),
    prompt: () => play(m => m.prompt()),
    wrong: () => play(m => m.wrong()),
    suggest: () => play(m => m.suggest()),
    /** At 0 points the power-down. Otherwise the landing for the points' tier, then counter clicks over `countSeconds`. */
    land: (points, countSeconds = 0) => play(m => m.land(points, countSeconds)),
    /** Call it on every tick of the clock: it plays only when `secondsLeft` changes, and only from 5 down to 1. */
    clock(secondsLeft) {
      const changed = secondsLeft !== lastSecond;
      lastSecond = secondsLeft;
      if (changed && secondsLeft >= 1 && secondsLeft <= 5) play(m => m.clock(secondsLeft));
    },
    /** Counter clicks from 0.2 s for `countSeconds`, then `rankIndex + 1` bells, and a horn for the top two ranks. */
    end: (rankIndex, countSeconds = 0) => play(m => m.end(rankIndex, countSeconds)),
  };
}

// Every `t` is in seconds from now.
function makeMachine(ac) {
  const out = ac.createGain();
  out.gain.value = VOLUME;
  out.connect(ac.createDynamicsCompressor()).connect(ac.destination);
  const verb = ac.createConvolver();
  verb.buffer = impulse(1.6, 3);
  verb.connect(out);
  const noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  function impulse(seconds, decay) {
    const len = Math.floor(ac.sampleRate * seconds), b = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** decay;
    }
    return b;
  }

  function envelope(g, at, o) {
    const v = o.v ?? .2, a = o.a ?? .004;
    g.gain.setValueAtTime(.0001, at);
    g.gain.linearRampToValueAtTime(v, at + a);
    if (o.hold) g.gain.setValueAtTime(v, at + Math.max(a, o.d - .04));
    g.gain.exponentialRampToValueAtTime(.0001, at + o.d);
  }

  function route(src, g, at, o) {
    let node = src;
    if (o.filter) {
      const f = ac.createBiquadFilter();
      f.type = o.filter;
      f.frequency.setValueAtTime(o.ff, at);
      if (o.ff2) f.frequency.exponentialRampToValueAtTime(o.ff2, at + o.d);
      f.Q.value = o.q ?? 1;
      node.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(out);
    if (o.wet) { const send = ac.createGain(); send.gain.value = o.wet; g.connect(send); send.connect(verb); }
  }

  // One oscillator note: f slides to f2 over `slide` seconds, then to f3 by the end.
  function tone(t, o) {
    const at = ac.currentTime + t + .01;
    const osc = ac.createOscillator(), g = ac.createGain();
    osc.type = o.type ?? 'square';
    osc.frequency.setValueAtTime(o.f, at);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, at + (o.slide ?? o.d));
    if (o.f3) osc.frequency.exponentialRampToValueAtTime(o.f3, at + o.d);
    if (o.vib) {
      const lfo = ac.createOscillator(), depth = ac.createGain();
      lfo.frequency.value = o.rate ?? 6;
      depth.gain.value = o.vib;
      lfo.connect(depth);
      depth.connect(osc.frequency);
      lfo.start(at);
      lfo.stop(at + o.d + .05);
    }
    envelope(g, at, o);
    route(osc, g, at, o);
    osc.start(at);
    osc.stop(at + o.d + .05);
  }

  function hiss(t, o) {
    const at = ac.currentTime + t + .01;
    const src = ac.createBufferSource(), g = ac.createGain();
    src.buffer = noise;
    src.loop = true;
    envelope(g, at, o);
    route(src, g, at, { filter: 'lowpass', ff: 4000, ...o });
    src.start(at, Math.random() * .5);
    src.stop(at + o.d + .05);
  }

  // Metal or glass: a few partials that ring and fade, the higher ones faster.
  function bell(t, f, o = {}) {
    (o.parts ?? [1, 2.76, 5.4, 8.93]).forEach((p, i) => tone(t, {
      type: 'sine', f: f * p, d: (o.d ?? 1.2) / (1 + i * .6), v: (o.v ?? .08) / (1 + i * 1.4), a: .002, wet: o.wet ?? .4,
    }));
  }

  const sfx = {
    clunk(t, v) { hiss(t, { ff: 2200, d: .05, v }); tone(t, { type: 'triangle', f: 95, f2: 60, d: .09, v: v * 1.2 }); },
    start(t) {
      tone(t, { type: 'sawtooth', f: 40, f2: 110, d: .75, v: .1, hold: true, filter: 'lowpass', ff: 500, ff2: 1200, wet: .15 });
      hiss(t, { filter: 'bandpass', ff: 700, q: 2, d: .75, v: .05, hold: true });
      this.clunk(t + .72, .3);
    },
    prompt(t) { for (let i = 0; i < 6; i++) hiss(t + i * .045, { filter: 'bandpass', ff: 3200, q: 5, d: .02, v: .25, wet: .1 }); },
    wrong(t) {
      for (const f of [70, 73.5]) tone(t, { type: 'sawtooth', f, d: .36, v: .09, hold: true, filter: 'lowpass', ff: 1600 });
      tone(t, { type: 'square', f: 140, d: .36, v: .03, hold: true });
    },
    suggest(t) { tone(t, { type: 'sine', f: 880, d: .09, v: .09, hold: true }); tone(t + .11, { type: 'sine', f: 988, d: .12, v: .09, hold: true }); },
    thud(t, pts) {
      tone(t, { type: 'sine', f: 95, f2: 36, slide: .25, d: .3 + pts / 300, v: .4 + pts / 400 });
      hiss(t, { ff: 900, ff2: 120, d: .2 + pts / 500, v: .32 });
      bell(t, 250 - pts * .8, { d: .5 + pts / 200, v: .05, wet: .35 });
      if (pts >= 70) { hiss(t + .13, { ff: 1800, ff2: 300, d: .15, v: .15 }); bell(t + .13, 330, { d: .6, v: .03 }); }
    },
    chime(t, pts) {
      const tier = tierOf(pts);
      if (tier === JOKE) {
        tone(t, { type: 'triangle', f: 220, f2: 640, slide: .08, f3: 240, d: .5, v: .2, vib: 60, rate: 16, filter: 'bandpass', ff: 900, q: 3 });
        return;
      }
      const len = .15 + tier * .1;
      tone(t, { type: 'sawtooth', f: 180, f2: 180 * 2 ** (tier / 2), d: len, v: .05, hold: true, filter: 'bandpass', ff: 800, ff2: 3000, q: 4 });
      const at = t + len;
      ({ 1: [72], 2: [76], 3: [79], 4: [76, 83], 5: [72, 76, 79] })[tier].forEach((m, i) => bell(at + i * .12, hz(m), { d: 1 + tier * .2, v: .06, parts: [1, 2, 3, 4.2, 5.4] }));
      if (tier === 5) this.clunk(at, .35);
    },
    tick(t) { hiss(t, { filter: 'bandpass', ff: 2400 + Math.random() * 300, q: 6, d: .012, v: .22 }); },
    miss(t) {
      tone(t, { type: 'sawtooth', f: 160, f2: 30, d: .9, v: .12, hold: true, filter: 'lowpass', ff: 1200, ff2: 150 });
      hiss(t, { ff: 600, ff2: 100, d: .9, v: .05 });
    },
    clock(t, n) {
      hiss(t, { filter: 'bandpass', ff: 1800, q: 4, d: .025, v: .3 });
      if (n <= 3) { tone(t + .02, { type: 'square', f: 660, d: .1, v: .04, hold: true }); tone(t + .14, { type: 'square', f: 880, d: .1, v: .04, hold: true }); }
    },
    end(t, r) {
      for (let i = 0; i < r; i++) bell(t + i * .28, hz(67 + [0, 5, 7, 12, 16][i]), { d: 1.4, v: .07, parts: [1, 2, 3, 4.2, 5.4] });
      if (r >= 4) for (const f of [110, 138.6, 164.8]) tone(t + r * .28, { type: 'sawtooth', f, d: .9 + (r - 4) * .4, v: .05, hold: true, filter: 'lowpass', ff: 900, wet: .3 });
    },
  };

  function count(t, seconds) {
    const n = clicks(seconds);
    for (let i = 0; i < n; i++) sfx.tick(t + i * seconds / n);
  }

  return {
    context: ac,
    // A short fade, because cutting the gain at once clicks.
    volume: on => out.gain.setTargetAtTime(on ? VOLUME : 0, ac.currentTime, .02),
    start: () => sfx.start(0),
    prompt: () => sfx.prompt(0),
    wrong: () => sfx.wrong(0),
    suggest: () => sfx.suggest(0),
    land(points, seconds) {
      if (points > 0) {
        sfx.thud(0, points);
        sfx.chime(.1, points);
        count(.2, seconds);
      } else sfx.miss(0);
    },
    clock: n => sfx.clock(0, n),
    end(rankIndex, seconds) {
      count(.2, seconds);
      sfx.end(.2 + seconds + .1, rankIndex + 1);
    },
  };
}

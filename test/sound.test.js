import test from 'node:test';
import assert from 'node:assert/strict';
import { createSound, SOUND_KEY } from '../public/sound.js';

// A stand-in for the browser's AudioContext, with the factory methods sound.js uses. Like the real one,
// it rejects non-finite values and times, negative times and exponential ramps to 0. It also rejects ramps
// below 0, which the real one allows. So a sound that runs without throwing scheduled only valid values.
// started counts started oscillators and buffer sources; lastStop is the latest time a source stops.
function fakeContext({ state = 'running' } = {}) {
  const ctx = { currentTime: 0, sampleRate: 8000, state, started: 0, lastStop: 0, resumed: 0, gains: [] };
  const valid = (v, t, what) => {
    if (!Number.isFinite(v) || !Number.isFinite(t) || t < 0) throw new Error(`${what}: ${v} at ${t}`);
  };
  const param = what => {
    let value = 0, target;
    return {
      get value() { return value; },
      set value(v) { valid(v, 0, what); value = v; },
      get target() { return target; },
      setTargetAtTime: (v, t, timeConstant) => {
        if (!(timeConstant > 0)) throw new Error(`${what}: time constant ${timeConstant}`);
        valid(v, t, what);
        target = v;
      },
      setValueAtTime: (v, t) => valid(v, t, what),
      linearRampToValueAtTime: (v, t) => valid(v, t, what),
      exponentialRampToValueAtTime: (v, t) => {
        if (!(v > 0)) throw new Error(`${what}: exponential ramp to ${v}`);
        valid(v, t, what);
      },
    };
  };
  const node = () => ({
    frequency: param('frequency'), gain: param('gain'), Q: param('Q'),
    connect: target => { if (!target) throw new Error('connect to nothing'); return target; },
    start: (t = 0, offset = 0) => { valid(offset, t, 'start'); ctx.started++; },
    stop: (t = 0) => { valid(0, t, 'stop'); ctx.lastStop = Math.max(ctx.lastStop, t); },
  });
  return Object.assign(ctx, {
    destination: node(),
    resume() { ctx.resumed++; },
    createOscillator: node, createGain: () => { const gain = node(); ctx.gains.push(gain); return gain; }, createBiquadFilter: node,
    createBufferSource: node, createConvolver: node, createDynamicsCompressor: node,
    createBuffer: (channels, length) => {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { getChannelData: i => data[i] };
    },
  });
}

const memory = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
const MOMENTS = s => [() => s.start(), () => s.prompt(), () => s.wrong(), () => s.suggest(),
  ...[0, 10, 15, 30, 60, 85, 100].map(p => () => s.land(p, 1)), ...[5, 4, 3, 2, 1].map(n => () => s.clock(n)),
  ...[0, 1, 2, 3, 4].map(r => () => s.end(r, 1.1))];

// A sound on its own fake context. made() counts the contexts it asked for.
function rig({ stored = {}, state } = {}) {
  const ctx = fakeContext({ state }), storage = memory(stored);
  let made = 0;
  const sound = createSound({ makeContext: () => { made++; return ctx; }, storage });
  return { sound, ctx, storage, made: () => made };
}
const after = play => { const { sound, ctx } = rig(); play(sound); return ctx; };
const sources = play => after(play).started;

test('no audio context exists until the first sound', () => {
  const { sound, made } = rig();
  assert.equal(made(), 0);
  sound.start();
  assert.equal(made(), 1);
  sound.prompt();
  assert.equal(made(), 1);
});

test('sound starts on and the choice is saved for the next visit', () => {
  const { sound, storage } = rig();
  assert.equal(sound.on, true);
  assert.equal(sound.toggle(), false);
  assert.equal(sound.on, false);
  assert.equal(storage.getItem(SOUND_KEY), 'off');
  assert.equal(createSound({ makeContext: fakeContext, storage }).on, false);
  assert.equal(sound.toggle(), true);
  assert.equal(storage.getItem(SOUND_KEY), 'on');
});

test('every moment schedules valid sound', () => {
  const { sound, ctx } = rig();
  MOMENTS(sound).forEach((play, i) => {
    const before = ctx.started;
    play();
    assert.ok(ctx.started > before, `moment ${i} made no sound`);
  });
});

test('a muted game makes no sound', () => {
  const { sound, ctx, made } = rig({ stored: { [SOUND_KEY]: 'off' } });
  assert.equal(sound.on, false);
  for (const play of MOMENTS(sound)) play();
  assert.equal(ctx.started, 0);
  assert.equal(made(), 0);
});

test('turning sound on unlocks audio', () => {
  const { sound, ctx, made } = rig({ stored: { [SOUND_KEY]: 'off' }, state: 'suspended' });
  assert.equal(sound.toggle(), true);
  assert.equal(made(), 1, 'the click creates the context');
  assert.equal(ctx.resumed, 1);
  sound.toggle();
  sound.toggle();
  assert.equal(ctx.resumed, 2, 'turning sound back on resumes the context');
  assert.equal(made(), 1);
});

test('without browser audio or storage, the game is silent and nothing throws', () => {
  const noAudio = [() => { throw new Error('no Web Audio'); }, () => undefined];
  for (const makeContext of noAudio) {
    const sound = createSound({ makeContext, storage: broken });
    assert.equal(sound.on, true);
    for (const play of MOMENTS(sound)) play();
    assert.equal(sound.toggle(), false);
    assert.equal(sound.toggle(), true, 'the button still toggles for the visit');
  }
  // Browsers that block site data throw on reading localStorage itself.
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  try {
    const sound = createSound({ makeContext: noAudio[0] });
    assert.equal(sound.on, true);
    assert.equal(sound.toggle(), false);
  } finally {
    delete globalThis.localStorage;
  }
});

test('the clock clicks once per second, only from 5 down to 1', () => {
  const once = sources(s => s.clock(5));
  assert.ok(once > 0);
  assert.equal(sources(s => { for (let i = 0; i < 4; i++) s.clock(5); }), once, 'four ticks in one second click once');
  assert.equal(sources(s => s.clock(6)), 0);
  assert.equal(sources(s => s.clock(0)), 0);
  assert.ok(sources(s => s.clock(3)) > once, 'the alarm beeps from 3 down');
  assert.equal(sources(s => { s.clock(5); s.clock(25); s.clock(5); }), 2 * once, 'the next prompt counts down again');

  const { sound, ctx } = rig({ stored: { [SOUND_KEY]: 'off' } });
  sound.clock(5);
  sound.toggle();
  sound.clock(5);
  assert.equal(ctx.started, 0, 'a second that began muted stays quiet');
  sound.clock(4);
  assert.ok(ctx.started > 0, 'the next second clicks');
});

test('the counter clicks 16 times a second of counting, and not at all without a count', () => {
  assert.equal(sources(s => s.land(30, 1)) - sources(s => s.land(30, 0)), 16);
  assert.equal(sources(s => s.end(0, 1)) - sources(s => s.end(0, 0)), 16);
  assert.equal(sources(s => s.land(0, 1)), sources(s => s.land(0, 0)), 'a miss only powers down');
});

test('bigger moments sound bigger', () => {
  assert.ok(after(s => s.land(100, 0)).lastStop > after(s => s.land(10, 0)).lastStop, 'a 100 rings longer than a 10');
  assert.ok(sources(s => s.end(4, 0)) > sources(s => s.end(0, 0)), 'the top rank plays more than the bottom');
});

test('muting silences sounds that are already playing', () => {
  const { sound, ctx } = rig();
  sound.end(4, 1.1);
  const master = ctx.gains[0]; // the first gain the machine makes is its master volume
  sound.toggle();
  assert.equal(master.gain.target, 0, 'the end jingle kept playing after mute');
  sound.toggle();
  assert.equal(master.gain.target, .5, 'unmuting did not restore the volume');
});

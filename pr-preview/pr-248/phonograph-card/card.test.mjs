// node --test 'phonograph-card/*.test.mjs'
import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, preset, notes, noteName, synthesize, cardSVG, blankCard } from './card.mjs';
import { soundToCard, toMono16k, NoTune, SR, transpose } from './pitch.mjs';

const names = card => notes(card).map(n => noteName(n.midi)).join(' ');
const ODE = 'E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4 D4 D4';

test('the built-in tunes are the tunes they say they are', () => {
  assert.equal(names(preset('ode')), ODE);
  assert.equal(names(preset('jacques')), 'C4 D4 E4 C4 C4 D4 E4 C4 E4 F4 G4 E4 F4 G4');
  assert.equal(names(preset('kotek')), 'G4 E4 E4 F4 D4 D4 C4 E4 G4 G4 E4 E4 F4 D4 D4 C4 E4 C4');
});

test('different pitches print differently', () => {
  const a = preset('ode'), b = preset('ode');
  b.pitch = b.pitch.map(p => 128 - p);
  assert.notEqual(cardSVG(a), cardSVG(b));
});

test('a hum: breathy, wobbling, sliding between notes, with a hum of mains under it', () => {
  const x = new Float32Array(SR * 5), tune = [48, 50, 52, 53, 55, 52, 48];
  let ph = 0, s = 3;
  for (let i = 0; i < x.length; i++) {
    const t = i / SR - .5, k = Math.floor(t / .6), u = t / .6 - k;
    s = s * 16807 % 2147483647;
    const on = t > 0 && k < tune.length;
    const from = tune[Math.max(0, k - 1)] ?? 48, to = tune[Math.min(k, 6)] ?? 48;
    const p = from + (to - from) * Math.min(1, u / .12) + .25 * Math.sin(t * 34);
    ph += 440 * 2 ** ((p - 69) / 12) / SR;
    let v = 0;
    for (let h = 1; h < 9; h++) v += Math.sin(2 * Math.PI * h * ph) * [0, .5, 1, .7, .3, .2, .1, .1, .05][h];
    x[i] = (on ? v * .12 : 0) + .004 * Math.sin(2 * Math.PI * 50 * t) + .012 * (s / 2147483647 - .5);
  }
  const { card } = soundToCard(x, 'Hum', 'test');
  assert.equal(names(card), 'C3 D3 E3 F3 G3 E3 C3');
});

test('a tune too high for the card moves by whole octaves', () => {
  const card = preset('ode');
  card.pitch = card.pitch.map(p => p + 24);
  const { card: got, moved } = soundToCard(toMono16k([synthesize(card, SR)], SR), 'Whistle', 'test');
  assert.equal(moved, -24);
  assert.deepEqual(notes(got).map(n => Math.round(n.midi) % 12), notes(preset('ode')).map(n => n.midi % 12));
});

test('a tune that spans the card but starts elsewhere changes key, never folds', () => {
  assert.equal(transpose([53, 60, 77]), -5);
  assert.equal(transpose([50, 60, 70]), 0);
});

test('noise and silence are refused, not turned into a tune', () => {
  let s = 5;
  const hiss = Float32Array.from({ length: SR * 3 }, () => (s = s * 16807 % 2147483647) / 2147483647 - .5);
  assert.throws(() => soundToCard(hiss, '', ''), NoTune);
  assert.throws(() => soundToCard(new Float32Array(SR), '', ''), NoTune);
  assert.throws(() => soundToCard(new Float32Array(0), '', ''), NoTune);
});

test('playback is bounded, and silent for a blank card', () => {
  for (const [id] of PRESETS) {
    const peak = synthesize(preset(id), 22050).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(peak > .3 && peak <= 1, `${id} ${peak}`);
  }
  assert.ok(synthesize(blankCard(), 8000).every(v => v === 0));
});

test('titles are escaped', () => assert.ok(!cardSVG({ ...preset('ode'), title: '<b>"&' }).includes('<b>')));

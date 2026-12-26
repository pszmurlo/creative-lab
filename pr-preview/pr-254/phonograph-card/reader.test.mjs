// node --test 'phonograph-card/*.test.mjs'
import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, preset, notes, noteName, ink, synthesize, CARD_W, CARD_H, COLS } from './card.mjs';
import { readCard, homography, agree } from './reader.mjs';
import { soundToCard, toMono16k } from './pitch.mjs';

const names = card => notes(card).map(n => noteName(n.midi)).join(' ');
const ODE = 'E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4 D4 D4';

// Draw the card's own shapes to pixels (even-odd, 2x2 per pixel)
function print(card, dpmm = 12) {
  const W = CARD_W * dpmm, H = CARD_H * dpmm, S = 2, sub = new Uint8Array(W * S * H * S), k = dpmm * S;
  for (const s of ink(card)) {
    const paths = s.poly ? [s.poly] : [s.ring[2], s.ring[3]].filter(Boolean).map(r => Array.from({ length: 48 }, (_, i) => [s.ring[0] + r * Math.cos(i / 24 * Math.PI), s.ring[1] + r * Math.sin(i / 24 * Math.PI)]));
    const ys = paths.flat().map(p => p[1] * k);
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(H * S, Math.max(...ys)); y++) {
      const xs = [];
      for (const p of paths) p.forEach(([x0, y0], i) => {
        const [x1, y1] = p[(i + 1) % p.length], a = y0 * k, b = y1 * k, m = y + .5;
        if ((a <= m) !== (b <= m)) xs.push((x0 + (x1 - x0) * (m - a) / (b - a)) * k);
      });
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) sub.fill(1, y * W * S + Math.round(xs[i]), y * W * S + Math.round(xs[i + 1]));
    }
  }
  const data = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) s += sub[(y * S + j) * W * S + x * S + i];
    data[y * W + x] = 240 - 215 * s / 4;
  }
  return { data, width: W, height: H, dpmm };
}

// A photo of that print: a table, a tilt, a lamp on one side, soft focus, grain, and paper that bows by `bow` mm
function photograph(sheet, { width = 1600, height = 1200, corners, blur = 1, noise = 6, bow = 0, seed = 7 }) {
  const map = homography(corners, [[0, 0], [CARD_W, 0], [CARD_W, CARD_H], [0, CARD_H]]);
  let img = new Float32Array(width * height), s = seed;
  const rnd = () => (s = s * 16807 % 2147483647) / 2147483647 - .5;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let v = 0;
    for (const [i, j] of [[-.25, -.25], [.25, -.25], [-.25, .25], [.25, .25]]) {
      let [mx, my] = map(x + i, y + j);
      my += bow * Math.sin(Math.PI * mx / CARD_W);
      const px = Math.floor(mx * sheet.dpmm), py = Math.floor(my * sheet.dpmm);
      v += px >= 0 && py >= 0 && px < sheet.width && py < sheet.height ? sheet.data[py * sheet.width + px] : 95 + 25 * Math.sin(x / 9 + Math.sin(y / 40) * 2);
    }
    img[y * width + x] = v / 4 * (.55 + .45 * x / width);
  }
  for (let pass = 0; pass < blur; pass++) for (const d of [1, width]) {
    const o = img.slice();
    for (let i = d; i < img.length - d; i++) o[i] = (img[i - d] + 2 * img[i] + img[i + d]) / 4;
    img = o;
  }
  return { data: Uint8Array.from(img, v => Math.max(0, Math.min(255, v + rnd() * noise * 2))), width, height };
}

const sheets = Object.fromEntries(PRESETS.map(([id]) => [id, print(preset(id))])), odeSheet = sheets.ode;
const TILT = [[190, 210], [1420, 120], [1500, 1010], [120, 1060]];
function drift(a, b) { // semitones between two cards, worst of the middle 95%, and how often they disagree on silence
  const d = [];
  let gaps = 0;
  for (let c = 0; c < COLS; c++) {
    const p = a.pitch[c], q = b.pitch[c];
    if (Number.isNaN(p) !== Number.isNaN(q)) gaps++;
    else if (!Number.isNaN(p)) d.push(Math.abs(p - q));
  }
  d.sort((x, y) => x - y);
  return { p95: d[Math.floor(d.length * .95)], gaps: gaps / COLS };
}

for (const [id, title] of PRESETS) test(`${title}: a tilted, uneven, grainy photo gives the same tune back`, () => {
  const card = preset(id), got = readCard(photograph(sheets[id], { corners: TILT }));
  assert.ok(got, 'card found');
  const { p95, gaps } = drift(card, got.card);
  assert.ok(p95 < .3, `pitch within 0.3 semitones, got ${p95}`);
  assert.ok(gaps < .03, `silences in the same places, ${gaps}`);
  if (id !== 'slide') assert.equal(names(got.card), names(card));
});

test('reads at any rotation, upside down included', () => {
  for (const deg of [35, 90, 180, 262]) {
    const a = deg * Math.PI / 180, corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [x * 560, y * 397])
      .map(([x, y]) => [750 + x * Math.cos(a) - y * Math.sin(a), 750 + x * Math.sin(a) + y * Math.cos(a)]);
    const got = readCard(photograph(odeSheet, { width: 1500, height: 1500, corners }));
    assert.equal(got && names(got.card), ODE, `${deg} degrees`);
  }
});

test('reads a steep view and a small, soft picture', () => {
  assert.equal(names(readCard(photograph(odeSheet, { corners: [[200, 100], [1350, 350], [1350, 850], [200, 1100]] })).card), ODE);
  assert.equal(names(readCard(photograph(odeSheet, { width: 640, height: 480, corners: [[16, 24], [624, 24], [624, 456], [16, 456]] })).card), ODE);
});

test('reads bowed paper and a soft 720p webcam frame', () => {
  assert.equal(names(readCard(photograph(odeSheet, { corners: TILT, bow: 3 })).card), ODE);
  const webcam = { width: 1280, height: 720, corners: [[190, 60], [1090, 70], [1110, 690], [170, 680]], blur: 2, noise: 10 };
  assert.equal(names(readCard(photograph(odeSheet, webcam)).card), ODE);
});

test('no card, no melody', () => {
  const grain = { data: Uint8Array.from({ length: 640 * 480 }, (_, i) => (i * 7919) % 251), width: 640, height: 480 };
  assert.equal(readCard(grain), null);
  assert.equal(readCard({ data: new Uint8Array(640 * 480).fill(200), width: 640, height: 480 }), null);
  const half = photograph(odeSheet, { corners: TILT.map(([x, y]) => [x - 700, y]) });
  assert.equal(readCard(half), null, 'a card half out of the frame');
});

test('two frames of one card agree, two tunes do not', () => {
  const a = readCard(photograph(odeSheet, { corners: TILT })).card;
  const b = readCard(photograph(odeSheet, { corners: TILT, seed: 99, noise: 9 })).card;
  assert.ok(agree(a, b));
  assert.ok(!agree(a, readCard(photograph(sheets.jacques, { corners: TILT })).card));
});

test('sound to card to photo to card keeps the melody', () => {
  const heard = soundToCard(toMono16k([synthesize(preset('ode'), 44100)], 44100), 'Heard', 'test');
  assert.equal(heard.moved, 0);
  assert.equal(names(heard.card), ODE);
  assert.equal(names(readCard(photograph(print(heard.card), { corners: TILT })).card), ODE);
});


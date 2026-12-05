'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Card = require('./card.js');

test('all 4 synth presets produce valid 512-sample cards', () => {
  for (const id of Card.PRESET_IDS) {
    const c = Card.makePreset(id);
    assert.equal(c.samples.length, Card.TOTAL_COLS);
    for (const s of c.samples) {
      assert.ok(s.amp >= 0 && s.amp <= 1);
      assert.ok(s.pitch >= 0 && s.pitch <= 1);
    }
  }
});

test('extractPatternFromPCM captures amplitude and pitch from a synthetic sine wave', () => {
  const sr = 22050;
  const pcm = new Float32Array(sr * 2);
  for (let i = 0; i < pcm.length; i++) {
    pcm[i] = Math.sin((2 * Math.PI * 440 * i) / sr) * (i < sr ? 0.9 : 0.2);
  }
  const c = Card.extractPatternFromPCM(pcm, sr, 'Test Sine');
  assert.equal(c.samples.length, Card.TOTAL_COLS);
  assert.ok(c.samples[20].amp > c.samples[400].amp, 'Louder first half should have larger amplitude');
  assert.ok(c.samples[20].pitch > 0.15 && c.samples[20].pitch < 0.45);
});

test('synthesizePCM produces non-silent bounded audio in [-1, 1]', () => {
  const c = Card.makePreset('chime');
  const pcm = Card.synthesizePCM(c, 16000);
  assert.ok(pcm.length > 16000);
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    assert.ok(Number.isFinite(pcm[i]));
    assert.ok(pcm[i] >= -1 && pcm[i] <= 1);
    if (Math.abs(pcm[i]) > peak) peak = Math.abs(pcm[i]);
  }
  assert.ok(peak > 0.2, `Expected audible peak > 0.2, got ${peak}`);
});

test('decodeCardImage decodes dark optical waveform bands back to amplitude', () => {
  const w = 128, h = 80; // 4 tracks * 20px each
  const luma = new Uint8Array(w * h).fill(255); // white background
  // Track 0, col 10: tall dark band (14 of 20 px)
  for (let y = 3; y < 17; y++) luma[y * w + 10] = 20;
  // Track 0, col 40: thin dark band (2 of 20 px)
  for (let y = 9; y < 11; y++) luma[y * w + 40] = 20;

  const decoded = Card.decodeCardImage(luma, w, h, 'Scan Test');
  assert.equal(decoded.samples.length, Card.TOTAL_COLS);
  assert.ok(decoded.samples[10].amp > 0.7, `Expected tall band amp > 0.7, got ${decoded.samples[10].amp}`);
  assert.ok(decoded.samples[40].amp < 0.2, `Expected thin band amp < 0.2, got ${decoded.samples[40].amp}`);
});

test('buildCardSVG outputs 148x105mm A6 card with 50mm scale bar and 4 tracks', () => {
  const svg = Card.buildCardSVG(Card.makePreset('beat'), 42);
  assert.ok(svg.includes('width="148mm" height="105mm"'));
  assert.ok(svg.includes('50 MM SCALE'));
  assert.ok(svg.includes('01') && svg.includes('04'));
  assert.ok(svg.includes('stroke="#c2210b"')); // playhead rendered
});

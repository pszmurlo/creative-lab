'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const PC = require('./volvelle.js');

test('all 6 presets pass validateSpec with zero errors', () => {
  const keys = Object.keys(PC.PRESETS);
  assert.deepEqual(keys, ['moon', 'star', 'hour', 'unit', 'cocktail', 'eot']);
  for (const k of keys) {
    const res = PC.validateSpec(PC.PRESETS[k]);
    assert.equal(res.ok, true, `${k} failed validation: ${res.errors.join('; ')}`);
  }
});

test('astronomical and logarithmic preset math is accurate', () => {
  // Equation of Time: Feb ~ -14m, Nov ~ +16m
  const feb = PC.ephemeris(46);
  const nov = PC.ephemeris(319);
  assert.ok(feb.eotMin < -12 && feb.eotMin > -16, `Expected Feb EoT ~ -14m, got ${feb.eotMin}`);
  assert.ok(nov.eotMin > 13 && nov.eotMin < 17, `Expected Nov EoT ~ +16m, got ${nov.eotMin}`);

  // Star Wheel: Sirius RA ~ 6.75h -> ~101.25 deg
  const sirius = PC.BRIGHT_STARS.find(s => s.label === 'SIRIUS');
  assert.ok(Math.abs(sirius.deg - 101.25) < 0.5);

  // Unit Wheel: km/mi conversion factor log10(1.6093) * 360 ~ 74.4 deg
  const kmMi = PC.PRESETS.unit.baseRings[1].items.find(i => i.label === 'KM/MI');
  assert.ok(Math.abs(kmMi.deg - Math.log10(1.6093) * 360) < 0.1);
});

test('hash round-trip works for presets and custom specs', () => {
  const h1 = PC.encodeHash({ preset: 'star', paper: 'Letter', angleDeg: 135 });
  const d1 = PC.decodeHash(h1);
  assert.equal(d1.preset, 'star');
  assert.equal(d1.paper, 'Letter');
  assert.equal(d1.angleDeg, 135);

  const custom = PC.makeCustomScaleSpec({ title: 'Kilometers', scale: 'linear', min: 0, max: 120, unit: 'km', paper: 'A4' });
  const h2 = PC.encodeHash({ preset: null, paper: 'A4', angleDeg: 72, spec: custom });
  const d2 = PC.decodeHash(h2);
  assert.equal(d2.preset, null);
  assert.equal(d2.angleDeg, 72);
  assert.equal(d2.spec.title, 'Kilometers');
});

test('parseCustomSpec rejects invalid JSON and out-of-bounds rings cleanly', () => {
  const badJson = PC.parseCustomSpec('{broken');
  assert.equal(badJson.ok, false);

  const badRings = PC.parseCustomSpec(JSON.stringify({
    baseR: 68,
    topR: 48,
    rivetR: 2,
    baseRings: [{ type: 'linear', rInner: 1, rOuter: 90, min: 0, max: 10 }],
  }));
  assert.equal(badRings.ok, false);
  assert.ok(badRings.errors.length > 0);
});

test('buildPrintSheetSVG includes all 4 Inkscape layers and fits A4 & Letter', () => {
  for (const paper of ['A4', 'Letter']) {
    const spec = { ...PC.PRESETS.cocktail, paper };
    const svg = PC.buildPrintSheetSVG(spec);
    for (const lbl of ['1 cut', '2 fold', '3 windows', '4 labels']) {
      assert.ok(svg.includes(`inkscape:label="${lbl}"`), `Missing layer ${lbl}`);
    }
    const [pw, ph] = PC.PAPERS[paper];
    assert.ok(svg.includes(`width="${pw}mm" height="${ph}mm"`));
  }
});

#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const DNA = require('../visual-dna.js');
const here = fileURLToPath(new URL('.', import.meta.url));
const indexPath = fileURLToPath(new URL('../paintings.js', import.meta.url));

function synthetic(seed, ar = 1) {
  let state = seed >>> 0;
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state >>> 24;
  };
  const luminance = Uint8Array.from({ length: 256 }, next);
  return DNA.prepare({
    Lr: luminance,
    pal: [
      [`#${next().toString(16).padStart(2, '0').repeat(3)}`, .7],
      [`#${next().toString(16).padStart(2, '0').repeat(3)}`, .3],
    ],
    ar,
  });
}

assert.deepEqual(Object.values(DNA.WEIGHTS).reduce((sum, value) => sum + value, 0), 1);
const first = synthetic(4, 1.5);
const second = synthetic(9, .7);
const identity = DNA.compare(first, first);
assert.equal(identity.score, 1);
assert.ok(Object.values(identity.scores).every(score => score === 1));

const mirrored = DNA.reflect(first);
const mirroredIdentity = DNA.compare(mirrored, first, true);
assert.equal(mirroredIdentity.score, 1);

const identityDisplay = DNA.calibrate(identity);
assert.equal(identityDisplay.score, 1);
assert.ok(Object.values(identityDisplay.scores).every(score => score === 1));
assert.deepEqual(Object.keys(DNA.TYPICAL).sort(), ['score', ...Object.keys(DNA.WEIGHTS)].sort());

const forward = DNA.compare(first, second);
const reverse = DNA.compare(second, first);
assert.equal(forward.score, reverse.score);
assert.equal(
  forward.score,
  Object.entries(DNA.WEIGHTS).reduce((sum, [key, weight]) => sum + forward.scores[key] * weight, 0),
);
for (const score of [forward.score, ...Object.values(forward.scores)]) assert.ok(score >= 0 && score <= 1);
const forwardDisplay = DNA.calibrate(forward);
for (const score of [forwardDisplay.score, ...Object.values(forwardDisplay.scores)]) assert.ok(score >= 0 && score <= 1);

const transparent = new Uint8ClampedArray(128 * 128 * 4);
const tiny = DNA.fingerprintFromPixels(transparent, 1, 1);
assert.equal(tiny.Lr[0], 255);
assert.equal(tiny.palette[0].hex, '#ffffff');
assert.equal(tiny.orientation, 'square');
assert.throws(() => DNA.fingerprintFromPixels(transparent, 0, 1), /positive/);
assert.throws(() => DNA.fingerprintFromPixels(transparent.slice(0, 4), 1, 1), /128×128/);

const opaque = new Uint8ClampedArray(128 * 128 * 4);
for (let offset = 0; offset < opaque.length; offset += 4) {
  opaque[offset] = 255;
  opaque[offset + 3] = 255;
}
const red = DNA.fingerprintFromPixels(opaque, 2, 1);
assert.equal(red.palette[0].hex, '#ff0000');
assert.equal(red.orientation, 'landscape');
assert.ok(red.flat);
assert.equal(DNA.compare(red, first).scores.composition, 0, 'a featureless image earns no composition credit');

const sandbox = { window: {} };
vm.runInNewContext(await readFile(indexPath, 'utf8'), sandbox, { filename: indexPath });
assert.ok(sandbox.window.PAINTINGS.length >= 600, 'expected the production-sized painting index');
const paintings = sandbox.window.PAINTINGS.map(painting => ({
  id: painting.id,
  dna: DNA.prepare({
    Lr: Uint8Array.from(Buffer.from(painting.L, 'base64')),
    Cr: Uint8Array.from(Buffer.from(painting.C, 'base64')),
    pal: painting.pal,
    ar: painting.ar,
  }),
}));

assert.ok(paintings.every(painting => !painting.dna.flat), 'no indexed painting should be featureless');

/* Calibration: TYPICAL must be the mean of every unrelated pair (best of straight and mirrored, as ranked). */
const best = (a, b) => {
  const normal = DNA.compare(a, b);
  const reflected = DNA.compare(a, b, true);
  return reflected.score > normal.score ? reflected : normal;
};
const keys = Object.keys(DNA.TYPICAL);
const sums = Object.fromEntries(keys.map(key => [key, 0]));
const displayed = [];
const topDisplayed = [];
let pairs = 0;
for (const a of paintings) {
  let top = null;
  for (const b of paintings) {
    if (a === b) continue;
    const result = best(a.dna, b.dna);
    for (const key of keys) sums[key] += key === 'score' ? result.score : result.scores[key];
    displayed.push(DNA.calibrate(result).score);
    if (!top || result.score > top.score) top = result;
    pairs++;
  }
  topDisplayed.push(DNA.calibrate(top).score);
}
const measured = Object.fromEntries(keys.map(key => [key, Number((sums[key] / pairs).toFixed(4))]));
for (const key of keys) {
  assert.ok(Math.abs(measured[key] - DNA.TYPICAL[key]) < .005,
    `TYPICAL.${key} is ${DNA.TYPICAL[key]} but the index measures ${measured[key]}; update visual-dna.js:\n${JSON.stringify(measured)}`);
}
const quantile = (values, q) => Float64Array.from(values).sort()[Math.floor(q * (values.length - 1))];
const bands = list => [.1, .5, .9].map(q => Math.round(100 * quantile(list, q)));
const [, randomMedian, randomP90] = bands(displayed);
const [, topMedian] = bands(topDisplayed);
assert.ok(randomMedian <= 10, `a typical unrelated pair should read low, got ${randomMedian}%`);
assert.ok(randomP90 <= 40, `unrelated pairs at p90 should stay below 40%, got ${randomP90}%`);
assert.ok(topMedian >= 40, `top-1 matches should read clearly higher, got ${topMedian}%`);

const rank = () => paintings.map(painting => {
  const normal = DNA.compare(first, painting.dna);
  const reflected = DNA.compare(first, painting.dna, true);
  const useMirrored = reflected.score > normal.score;
  return {
    id: painting.id,
    flip: useMirrored,
    score: useMirrored ? reflected.score : normal.score,
  };
}).sort((a, b) => b.score - a.score || a.id - b.id).slice(0, 9);

const start = performance.now();
const ranking = rank();
const elapsed = performance.now() - start;
assert.deepEqual(ranking, rank());
assert.equal(ranking.length, 9);
assert.ok(ranking.every((result, index) => !index || ranking[index - 1].score >= result.score));
assert.ok(elapsed < 2000, `650-item ranking took ${elapsed.toFixed(1)}ms`);

console.log(`Visual DNA verification passed: ${paintings.length} paintings ranked in ${elapsed.toFixed(1)}ms.`);
console.log(`Displayed score, p10/median/p90: unrelated pairs ${bands(displayed).join('/')}%, top-1 matches ${bands(topDisplayed).join('/')}%.`);
console.log(`Measured anchors: ${JSON.stringify(measured)}`);
console.log(`Verification script: ${here}`);

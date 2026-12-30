'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Radio = require('./radio.js');

const SAMPLE_BLOCK = {
  R: 200,
  buildings: [
    { cx: -100, cy: 0, h: 32, rings: [[[-110, -10], [-90, -10], [-90, 10], [-110, 10]]] },
    { cx: -85, cy: 15, h: 24, rings: [[[-95, 5], [-75, 5], [-75, 25], [-95, 25]]] },
  ],
  roads: [
    { cls: 'primary', a: [0, -180], b: [0, 180] },
  ],
  green: [
    [[[70, -60], [160, -60], [160, 60], [70, 60]]],
  ],
  water: [
    [[[-60, 100], [60, 100], [60, 190], [-60, 190]]],
  ],
};

test('sampleSpatialScene distinguishes built-up, road, green, and water zones', () => {
  const cache = new Map();
  const built = Radio.sampleSpatialScene(SAMPLE_BLOCK, -95, 5, cache);
  const road = Radio.sampleSpatialScene(SAMPLE_BLOCK, 2, 0, cache);
  const park = Radio.sampleSpatialScene(SAMPLE_BLOCK, 115, 0, cache);
  const water = Radio.sampleSpatialScene(SAMPLE_BLOCK, 0, 145, cache);

  assert.ok(built.buildingCount >= 2 && built.buildingDensity > 0);
  assert.ok(road.roadProximity > 0.7);
  assert.ok(park.greenCoverage > 0.8);
  assert.ok(water.waterCoverage > 0.8);

  // Quantized cache hit returns identical object
  const builtAgain = Radio.sampleSpatialScene(SAMPLE_BLOCK, -95.2, 5.1, cache);
  assert.strictEqual(builtAgain, built);
});

test('sampleSpatialScene handles empty feature sets gracefully', () => {
  const empty = Radio.sampleSpatialScene({ R: 200, buildings: [], roads: [], green: [], water: [] }, 10, -20);
  assert.equal(empty.buildingCount, 0);
  assert.equal(empty.roadProximity, 0);
  assert.equal(empty.greenCoverage, 0);
  assert.equal(empty.waterCoverage, 0);
  assert.ok(Number.isFinite(empty.stereoPan));
});

test('appendRoutePoint and interpolateRoute handle 0, 1, and multi-point routes', () => {
  assert.deepEqual(Radio.interpolateRoute([], 0.5), [0, 0]);
  assert.deepEqual(Radio.interpolateRoute([[10, 20]], 0.5), [10, 20]);

  const route = [];
  Radio.appendRoutePoint(route, 0, 0);
  Radio.appendRoutePoint(route, 1, 1); // < 3m, skipped
  Radio.appendRoutePoint(route, 100, 0);
  assert.equal(route.length, 2);
  assert.deepEqual(Radio.interpolateRoute(route, 0.5), [50, 0]);
});

test('pickRadioVoice stays bounded and uses the chosen musical scale', () => {
  const scene = Radio.sampleSpatialScene(SAMPLE_BLOCK, -95, 5);
  const steps = [0, 2, 4, 7, 9];
  const v = Radio.pickRadioVoice(scene, steps, 0);
  assert.ok(steps.includes((v.midi - 45) % 12));
  assert.ok(v.vel > 0 && v.vel <= 1);
  assert.ok(v.pan >= -1 && v.pan <= 1);
  assert.ok(v.cutoffHz >= 700);
});

test('building and road gates follow density and the street, step by step', () => {
  const street = Radio.sampleSpatialScene(SAMPLE_BLOCK, 2, 0, new Map());
  const park = Radio.sampleSpatialScene(SAMPLE_BLOCK, 115, 0, new Map());
  assert.equal(Radio.roadTicks(street, 0), true);
  assert.equal(Radio.roadTicks(street, 1), false);
  assert.equal(Radio.roadTicks(park, 0), false);
  const built = Radio.sampleSpatialScene(SAMPLE_BLOCK, -95, 5, new Map());
  const count = density => Array.from({ length: 100 }, (_, i) => Radio.buildingRings(built, density, i)).filter(Boolean).length;
  assert.deepEqual([count('calm'), count('balanced'), count('lively')], [55, 75, 92]);
  assert.equal(Radio.buildingRings(park, 'lively', 0), false);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Cam = require('./cam.js');

test('all motions and laws are C1 tangent-continuous and keep full follower contact', () => {
  for (const motion of Cam.MOTIONS) {
    for (const law of Cam.LAWS) {
      for (const lobes of [1, 2]) {
        const spec = Cam.sanitizeSpec({ motion, law, lobes, baseR: 20, lift: 12, seed: 173 });
        const profile = Cam.sampleCamProfile(spec, 360);
        assert.equal(profile.tangentContinuous, true, `${motion}/${law}/${lobes} should be tangent-continuous`);
        assert.equal(profile.fullContact, true, `${motion}/${law}/${lobes} should keep full contact (maxPA=${profile.maxPressureAngleDeg.toFixed(1)})`);
        assert.ok(profile.minR >= 20);
        assert.ok(profile.maxPressureAngleDeg < 35, `Pressure angle ${profile.maxPressureAngleDeg.toFixed(1)}° >= 35°`);
      }
    }
  }
});

test('frame geometry guarantees crank and cam clearance with aligned axle holes', () => {
  for (const baseR of [20, 28]) {
    for (const lift of [6, 12]) {
      const g = Cam.frameGeometry({ baseR, lift });
      assert.ok(g.clearanceMm > 0, 'crank must clear desk');
      assert.ok(g.camClearanceMm >= 6, 'cam must clear desk');
      assert.equal(g.axleX, g.boxW / 2);
      assert.ok(g.boxH > g.axleY + 30);
    }
  }
});

test('hash round-trip and seed determinism reproduce identical cam profiles', () => {
  const spec = Cam.sanitizeSpec({ motion: 'nod', law: 'harmonic', lift: 11, baseR: 25, lobes: 2, paper: 'Letter', seed: 4242 });
  const hash = Cam.encodeHash(spec);
  const decoded = Cam.decodeHash(hash);
  assert.deepEqual(decoded, spec);

  const p1 = Cam.sampleCamProfile(spec, 90);
  const p2 = Cam.sampleCamProfile(decoded, 90);
  assert.deepEqual(p1.points, p2.points);
});

test('figurePose uses the exact same evalCam lift as sampleCamProfile', () => {
  const spec = Cam.sanitizeSpec({ motion: 'flap', law: 'cycloidal', lift: 12, baseR: 22, lobes: 2, seed: 99 });
  const profile = Cam.sampleCamProfile(spec, 72);
  for (const pt of profile.points) {
    const pose = Cam.figurePose(spec, pt.theta);
    assert.ok(Math.abs(pose.liftMm - (pt.r - spec.baseR)) < 1e-9);
    assert.ok(Math.abs(pose.normLift - pt.s) < 1e-9);
  }
});

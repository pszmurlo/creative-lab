'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Cam = require('./cam.js');

// Every setting the sliders allow
function* allSpecs() {
  const { baseR: [b0, b1], lift: [l0, l1], step } = Cam.LIMITS;
  for (const motion of Cam.MOTIONS) for (const law of Cam.LAWS) for (const lobes of [1, 2])
    for (let baseR = b0; baseR <= b1 + 1e-9; baseR += step) for (let lift = l0; lift <= l1 + 1e-9; lift += step)
      yield { motion, law, lobes, baseR, lift };
}

test('every cam is tangent-continuous, under 35° pressure angle, and gravity keeps the follower on it', () => {
  for (const spec of allSpecs()) {
    const p = Cam.sampleCamProfile(spec, 360);
    const name = JSON.stringify(spec);
    assert.equal(p.tangentContinuous, true, `${name} slope jumps`);
    assert.ok(p.maxPressureAngleDeg < 35, `${name} pressure angle ${p.maxPressureAngleDeg.toFixed(1)}°`);
    assert.ok(p.maxDropG < 0.5, `${name} drops away at ${p.maxDropG.toFixed(2)} g`);
    assert.ok(Math.abs(p.minR - spec.baseR) < 1e-6 && Math.abs(p.maxR - (spec.baseR + spec.lift)) < 1e-6);
  }
});

test('the box clears the cam\'s whole swept circle, and the crank clears the table', () => {
  for (const spec of allSpecs()) {
    const g = Cam.frameGeometry(spec);
    assert.ok(g.sideClearance >= 3, 'side walls');
    assert.ok(g.floorClearance >= 4, 'table');
    assert.ok(g.lidClearance >= 4, 'lid');
    assert.ok(g.crankClearance >= 6, 'crank pin above the table');
    assert.equal(g.axleX, g.boxW / 2);
    assert.ok(g.rodLength < 60, 'the follower rod is cut from one toothpick');
  }
});

test('every part fits on one A4 or Letter sheet, inside the margins, without overlapping', () => {
  for (const base of allSpecs()) for (const paper of Object.keys(Cam.PAPERS)) {
    const spec = { ...base, paper };
    const L = Cam.sheetLayout(spec);
    const name = JSON.stringify(spec);
    assert.equal(L.fits, true, `${name} needs ${L.usedH.toFixed(1)} of ${L.area.h} mm`);
    assert.equal(L.placed.length, Cam.partSizes(spec).length);
    for (const p of L.placed) {
      assert.ok(p.x >= L.area.x - 1e-9 && p.x + p.w <= L.area.x + L.area.w + 1e-9, `${name} ${p.id} out of the sides`);
      assert.ok(p.y >= L.area.y - 1e-9 && p.y + p.h <= L.area.y + L.area.h + 1e-9, `${name} ${p.id} out of the top or bottom`);
    }
    for (let i = 0; i < L.placed.length; i++) for (let j = i + 1; j < L.placed.length; j++) {
      const a = L.placed[i], b = L.placed[j];
      const apart = a.x + a.w <= b.x + 1e-9 || b.x + b.w <= a.x + 1e-9 || a.y + a.h <= b.y + 1e-9 || b.y + b.h <= a.y + 1e-9;
      assert.ok(apart, `${name} ${a.id} overlaps ${b.id}`);
    }
  }
});

test('the levers rest on the rod and rise with it, by the same law as the cam', () => {
  for (const motion of Cam.MOTIONS) {
    const spec = Cam.sanitizeSpec({ motion, lift: 10, baseR: 20 });
    const lever = Cam.LEVERS[motion];
    assert.ok(Math.abs(Cam.leverAngle(lever, 0)) < 1e-9, `${motion} lever is level at rest`);
    let prev = -1;
    for (let i = 0; i <= 10; i++) {
      const a = Cam.leverAngle(lever, i);
      assert.ok(a > prev, `${motion} lever rises with the rod`);
      prev = a;
      // The lever's lower edge passes through the rod tip
      const phi = a * Math.PI / 180;
      const edgeY = lever.reach * Math.tan(phi) - lever.half / Math.cos(phi);
      assert.ok(Math.abs(edgeY - (i - lever.half)) < 1e-6, `${motion} lever touches the rod at lift ${i}`);
    }
    const profile = Cam.sampleCamProfile(spec, 72);
    for (const pt of profile.points) {
      const pose = Cam.figurePose(spec, pt.theta);
      assert.ok(Math.abs(pose.liftMm - (pt.r - spec.baseR)) < 1e-9);
    }
    const shapes = Cam.figureShapes(motion);
    for (const lv of shapes.levers) {
      const b = Cam.bbox(lv.outline);
      assert.ok(b.x0 < 0 && b.x1 > lever.reach, `${motion} ${lv.id} reaches over the rod`);
      assert.ok(Math.abs(b.y0 + lever.half) < 1e-6 || lv.id === 'arm', `${motion} ${lv.id} lower edge`);
    }
  }
});

test('hash round-trip, and links from the first version still open', () => {
  const spec = Cam.sanitizeSpec({ motion: 'nod', law: 'harmonic', lift: 9.5, baseR: 21, lobes: 2, paper: 'Letter' });
  assert.deepEqual(Cam.decodeHash(Cam.encodeHash(spec)), spec);
  const old = Cam.decodeHash('#flap,cycloidal,12,28,2,A4,173');
  assert.deepEqual(old, { motion: 'flap', law: 'cycloidal', lift: 10, baseR: 22, lobes: 2, paper: 'A4' });
  assert.deepEqual(Cam.decodeHash('#nonsense'), Cam.sanitizeSpec());
});

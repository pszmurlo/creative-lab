(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.PaperAutomatonCam = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TAU = Math.PI * 2;
  const DEG = 180 / Math.PI;
  const PAPERS = Object.freeze({
    A4: [210, 297],
    Letter: [215.9, 279.4],
  });
  const MOTIONS = Object.freeze(['wave', 'nod', 'flap']);
  const LAWS = Object.freeze(['cycloidal', 'harmonic']);

  const DEFAULTS = Object.freeze({
    motion: 'wave',
    law: 'cycloidal',
    baseR: 22,
    lift: 12,
    lobes: 1,
    paper: 'A4',
    seed: 173,
  });

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function mulberry32(seed) {
    let a = (Number(seed) >>> 0) || 1;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function sanitizeSpec(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const motion = MOTIONS.includes(src.motion) ? src.motion : DEFAULTS.motion;
    const law = LAWS.includes(src.law) ? src.law : DEFAULTS.law;
    const paper = Object.prototype.hasOwnProperty.call(PAPERS, src.paper) ? src.paper : DEFAULTS.paper;
    const lobes = Number(src.lobes) === 2 ? 2 : 1;
    const baseRNum = Number(src.baseR);
    const liftNum = Number(src.lift);
    const seedNum = parseInt(src.seed, 10);

    const baseR = Number.isFinite(baseRNum) ? Math.round(clamp(baseRNum, 20, 28) * 10) / 10 : DEFAULTS.baseR;
    const lift = Number.isFinite(liftNum) ? Math.round(clamp(liftNum, 6, 12) * 10) / 10 : DEFAULTS.lift;
    const seed = Number.isFinite(seedNum) && seedNum >= 1 ? clamp(seedNum, 1, 999999) : DEFAULTS.seed;

    return { motion, law, baseR, lift, lobes, paper, seed };
  }

  function encodeHash(rawSpec) {
    const s = sanitizeSpec(rawSpec);
    return `#${s.motion},${s.law},${s.lift},${s.baseR},${s.lobes},${s.paper},${s.seed}`;
  }

  function decodeHash(hashStr) {
    const raw = String(hashStr || '').replace(/^#/, '').trim();
    if (!raw) return sanitizeSpec();
    const parts = raw.split(',');
    return sanitizeSpec({
      motion: parts[0],
      law: parts[1],
      lift: parts[2],
      baseR: parts[3],
      lobes: parts[4],
      paper: parts[5],
      seed: parts[6],
    });
  }

  // Standard cam motion laws on u in [0, 1], both C1-smooth (s'(0) = s'(1) = 0).
  function evalSegment(u, law) {
    const x = clamp(u, 0, 1);
    if (law === 'harmonic') {
      return {
        s: 0.5 * (1 - Math.cos(Math.PI * x)),
        dsDu: 0.5 * Math.PI * Math.sin(Math.PI * x),
      };
    }
    return {
      s: x - Math.sin(TAU * x) / TAU,
      dsDu: 1 - Math.cos(TAU * x),
    };
  }

  // Deterministic timing table per motion and seed (in [0, 1] of one lobe).
  function lobeTiming(spec) {
    const rng = mulberry32(spec.seed);
    const jitter = (rng() - 0.5) * 0.04;

    if (spec.motion === 'nod') {
      if (spec.lobes === 2) {
        return { riseEnd: 0.48, topEnd: 0.50, retEnd: 0.98 };
      }
      return {
        riseEnd: 0.36 + jitter,
        topEnd: 0.52 + jitter,
        retEnd: 0.88 + jitter,
      };
    }

    if (spec.motion === 'flap') {
      if (spec.lobes === 2) {
        return { riseEnd: 0.45, topEnd: 0.47, retEnd: 0.98 };
      }
      return {
        riseEnd: 0.36 + jitter,
        topEnd: 0.42 + jitter,
        retEnd: 0.94,
      };
    }

    // 'wave'
    if (spec.lobes === 2) {
      return { riseEnd: 0.49, topEnd: 0.51, retEnd: 0.99 };
    }
    return {
      riseEnd: 0.48 + jitter,
      topEnd: 0.50 + jitter,
      retEnd: 0.98,
    };
  }

  function evalCam(rawSpec, thetaRad) {
    const spec = sanitizeSpec(rawSpec);
    const lobes = spec.lobes;
    const t = ((thetaRad % TAU) + TAU) % TAU;
    const phi = ((t * lobes) / TAU) % 1;
    const timing = lobeTiming(spec);
    const dPhiDtheta = lobes / TAU;

    let s = 0;
    let dsDphi = 0;

    if (phi < timing.riseEnd) {
      const span = timing.riseEnd;
      const seg = evalSegment(phi / span, spec.law);
      s = seg.s;
      dsDphi = seg.dsDu / span;
    } else if (phi < timing.topEnd) {
      s = 1;
      dsDphi = 0;
    } else if (phi < timing.retEnd) {
      const span = timing.retEnd - timing.topEnd;
      const seg = evalSegment((phi - timing.topEnd) / span, spec.law);
      s = 1 - seg.s;
      dsDphi = -seg.dsDu / span;
    } else {
      s = 0;
      dsDphi = 0;
    }

    const r = spec.baseR + spec.lift * s;
    const dsDtheta = dsDphi * dPhiDtheta;
    const drDtheta = spec.lift * dsDtheta;
    const pressureAngleDeg = Math.atan2(Math.abs(drDtheta), Math.max(1e-6, r)) * DEG;

    return { theta: t, s, dsDtheta, r, drDtheta, pressureAngleDeg };
  }

  function sampleCamProfile(rawSpec, steps) {
    const spec = sanitizeSpec(rawSpec);
    const count = Math.max(36, Math.round(steps || 180));
    const points = [];
    let maxPressureAngleDeg = 0;
    let minR = Infinity;
    let maxR = -Infinity;

    for (let i = 0; i < count; i++) {
      const theta = (i / count) * TAU;
      const ev = evalCam(spec, theta);
      const x = ev.r * Math.cos(theta);
      const y = ev.r * Math.sin(theta);
      if (ev.pressureAngleDeg > maxPressureAngleDeg) maxPressureAngleDeg = ev.pressureAngleDeg;
      if (ev.r < minR) minR = ev.r;
      if (ev.r > maxR) maxR = ev.r;
      points.push({
        theta,
        x,
        y,
        r: ev.r,
        s: ev.s,
        dsDtheta: ev.dsDtheta,
        pressureAngleDeg: ev.pressureAngleDeg,
      });
    }

    // Verify C1 wraparound & contact invariants
    let maxJump = 0;
    for (let i = 0; i < count; i++) {
      const a = points[i];
      const b = points[(i + 1) % count];
      const dTheta = TAU / count;
      const numericDr = (b.r - a.r) / dTheta;
      const analyticDr = 0.5 * (spec.lift * a.dsDtheta + spec.lift * b.dsDtheta);
      const err = Math.abs(numericDr - analyticDr);
      if (err > maxJump) maxJump = err;
    }

    return {
      spec,
      points,
      maxPressureAngleDeg,
      minR,
      maxR,
      tangentContinuous: maxJump < 2.5,
      fullContact: minR > 0 && maxPressureAngleDeg < 35,
    };
  }

  function frameGeometry(rawSpec) {
    const spec = sanitizeSpec(rawSpec);
    const maxR = spec.baseR + spec.lift;
    const axleY = Math.max(46, Math.ceil(maxR + 6));
    const crankArm = 30;
    const boxW = 76;
    const boxD = 46;
    const boxH = Math.max(84, axleY + 38);
    return {
      boxW,
      boxD,
      boxH,
      axleX: boxW / 2,
      axleY,
      axleHoleR: 2,
      crankArm,
      clearanceMm: axleY - crankArm,
      camClearanceMm: axleY - maxR,
      slotW: 8,
      slotH: 4,
    };
  }

  function figurePose(rawSpec, thetaRad) {
    const spec = sanitizeSpec(rawSpec);
    const ev = evalCam(spec, thetaRad);
    const liftMm = spec.lift * ev.s;
    return {
      theta: ev.theta,
      normLift: ev.s,
      liftMm,
      pressureAngleDeg: ev.pressureAngleDeg,
      armAngleDeg: -22 + ev.s * 54,
      headAngleDeg: -10 + ev.s * 28,
      wingAngleDeg: -18 + ev.s * 48,
    };
  }

  return {
    TAU,
    PAPERS,
    MOTIONS,
    LAWS,
    DEFAULTS,
    sanitizeSpec,
    encodeHash,
    decodeHash,
    evalSegment,
    evalCam,
    sampleCamProfile,
    frameGeometry,
    figurePose,
  };
}));

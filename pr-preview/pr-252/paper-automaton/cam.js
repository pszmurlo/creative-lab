// Paper Automaton geometry: the cam, the box sized around it, the lever that turns lift into motion,
// and the sheet layout. All lengths in mm. Pure functions, shared by the page and its node tests.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.PaperAutomatonCam = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TAU = Math.PI * 2;
  const DEG = 180 / Math.PI;
  const G = 9810; // mm/s²
  const PAPERS = Object.freeze({ A4: [210, 297], Letter: [215.9, 279.4] });
  const MOTIONS = Object.freeze(['wave', 'nod', 'flap']);
  const LAWS = Object.freeze(['cycloidal', 'harmonic']);
  // The ranges keep every part on one sheet of A4 or Letter (see sheetLayout and its test)
  const LIMITS = Object.freeze({ baseR: [18, 22], lift: [6, 10], step: 0.5, maxRpm: 60 });
  const DEFAULTS = Object.freeze({ motion: 'wave', law: 'cycloidal', baseR: 20, lift: 10, lobes: 1, paper: 'A4' });

  // Build: three toothpicks (axle, follower rod, crank handle), scissors and a glue stick.
  const BOX = Object.freeze({ clear: 3, floor: 4, lidGap: 4, depth: 30, crankArm: 22 });
  const HOLE = Object.freeze({ tight: 1.0, loose: 1.5 }); // radii for a ~2 mm toothpick: glued in, or turning free
  const ROD = Object.freeze({ standUp: 30, footR: 6 }); // rod top above the lid at rest; foot disc on the cam
  // Each figure is a lever pinned to a body that stands on the lid. The rod lifts the lever at reach mm
  // from its pin; half is the lever's half-width (its lower edge rides on the rod).
  const LEVERS = Object.freeze({
    wave: { reach: 10, half: 4 },
    nod: { reach: 12, half: 8 },
    flap: { reach: 12, half: 4, pinX: 7 },
  });

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  const snap = v => Math.round(v / LIMITS.step) * LIMITS.step;

  function sanitizeSpec(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const num = (v, [lo, hi], d) => { const n = Number(v); return Number.isFinite(n) && String(v).trim() !== '' ? snap(clamp(n, lo, hi)) : d; };
    return {
      motion: MOTIONS.includes(src.motion) ? src.motion : DEFAULTS.motion,
      law: LAWS.includes(src.law) ? src.law : DEFAULTS.law,
      baseR: num(src.baseR, LIMITS.baseR, DEFAULTS.baseR),
      lift: num(src.lift, LIMITS.lift, DEFAULTS.lift),
      lobes: Number(src.lobes) === 2 ? 2 : 1,
      paper: Object.prototype.hasOwnProperty.call(PAPERS, src.paper) ? src.paper : DEFAULTS.paper,
    };
  }

  function encodeHash(rawSpec) {
    const s = sanitizeSpec(rawSpec);
    return `#${s.motion},${s.law},${s.lift},${s.baseR},${s.lobes},${s.paper}`;
  }

  // Also reads the first version's links, which carried a seed as a seventh field
  function decodeHash(hashStr) {
    const raw = String(hashStr || '').replace(/^#/, '').trim();
    if (!raw) return sanitizeSpec();
    const [motion, law, lift, baseR, lobes, paper] = raw.split(',');
    return sanitizeSpec({ motion, law, lift, baseR, lobes, paper });
  }

  // Standard cam motion laws on u in [0, 1], both with zero slope at the ends (C1 against the dwells).
  function evalSegment(u, law) {
    const x = clamp(u, 0, 1);
    if (law === 'harmonic') {
      return { s: 0.5 * (1 - Math.cos(Math.PI * x)), dsDu: 0.5 * Math.PI * Math.sin(Math.PI * x), d2sDu2: 0.5 * Math.PI * Math.PI * Math.cos(Math.PI * x) };
    }
    return { s: x - Math.sin(TAU * x) / TAU, dsDu: 1 - Math.cos(TAU * x), d2sDu2: TAU * Math.sin(TAU * x) };
  }

  // Rise, dwell at the top, return, dwell at the bottom, as fractions of one lobe.
  // Flap rises fast and settles slowly; wave and nod are even.
  function lobeTiming(spec) {
    if (spec.lobes === 2) return { riseEnd: 0.48, topEnd: 0.50, retEnd: 0.98 };
    if (spec.motion === 'nod') return { riseEnd: 0.36, topEnd: 0.52, retEnd: 0.88 };
    if (spec.motion === 'flap') return { riseEnd: 0.36, topEnd: 0.42, retEnd: 0.94 };
    return { riseEnd: 0.48, topEnd: 0.50, retEnd: 0.98 };
  }

  // theta: crank angle in radians. s is the normalised lift, r the cam radius under the follower.
  function evalCam(rawSpec, thetaRad) {
    const spec = sanitizeSpec(rawSpec);
    const t = ((thetaRad % TAU) + TAU) % TAU;
    const phi = ((t * spec.lobes) / TAU) % 1;
    const { riseEnd, topEnd, retEnd } = lobeTiming(spec);
    let s = 0, dsDphi = 0, d2sDphi2 = 0;
    if (phi < riseEnd) {
      const seg = evalSegment(phi / riseEnd, spec.law);
      s = seg.s; dsDphi = seg.dsDu / riseEnd; d2sDphi2 = seg.d2sDu2 / (riseEnd * riseEnd);
    } else if (phi < topEnd) {
      s = 1;
    } else if (phi < retEnd) {
      const span = retEnd - topEnd, seg = evalSegment((phi - topEnd) / span, spec.law);
      s = 1 - seg.s; dsDphi = -seg.dsDu / span; d2sDphi2 = -seg.d2sDu2 / (span * span);
    }
    const dPhiDtheta = spec.lobes / TAU;
    const r = spec.baseR + spec.lift * s;
    const drDtheta = spec.lift * dsDphi * dPhiDtheta;
    // Translating follower on the cam's centre line: pressure angle from the profile's slope
    const pressureAngleDeg = Math.atan2(Math.abs(drDtheta), r) * DEG;
    return { theta: t, s, dsDtheta: dsDphi * dPhiDtheta, r, drDtheta, pressureAngleDeg, d2sDphi2 };
  }

  // Follower acceleration (mm/s²) at a crank speed; negative is the cam pulling away underneath it
  function followerAccel(spec, thetaRad, rpm) {
    const ev = evalCam(spec, thetaRad);
    const phiRate = spec.lobes * rpm / 60; // lobes per second
    return spec.lift * ev.d2sDphi2 * phiRate * phiRate;
  }

  // The cam as seen from the crank side, which is the side printed on the sheet. Turning the crank clockwise
  // brings the profile under the follower in order of rising theta, so points run anticlockwise on screen (y down).
  function sampleCamProfile(rawSpec, steps) {
    const spec = sanitizeSpec(rawSpec);
    const count = Math.max(36, Math.round(steps || 180));
    const points = [];
    let maxPressureAngleDeg = 0, minR = Infinity, maxR = -Infinity, maxDrop = 0;
    for (let i = 0; i < count; i++) {
      const theta = (i / count) * TAU;
      const ev = evalCam(spec, theta);
      maxPressureAngleDeg = Math.max(maxPressureAngleDeg, ev.pressureAngleDeg);
      minR = Math.min(minR, ev.r); maxR = Math.max(maxR, ev.r);
      maxDrop = Math.max(maxDrop, -followerAccel(spec, theta, LIMITS.maxRpm));
      points.push({ theta, x: ev.r * Math.cos(theta), y: -ev.r * Math.sin(theta), r: ev.r, s: ev.s, dsDtheta: ev.dsDtheta, pressureAngleDeg: ev.pressureAngleDeg });
    }
    // Slope continuity, including the wrap from 360° back to 0°
    let maxJump = 0;
    const dTheta = TAU / count;
    for (let i = 0; i < count; i++) {
      const a = points[i], b = points[(i + 1) % count];
      maxJump = Math.max(maxJump, Math.abs((b.r - a.r) / dTheta - 0.5 * spec.lift * (a.dsDtheta + b.dsDtheta)));
    }
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    return {
      spec, points, minR, maxR, maxPressureAngleDeg,
      bounds: { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) },
      tangentContinuous: maxJump < 0.5,
      // Gravity returns the follower: contact holds while the cam never drops away faster than half of g
      maxDropG: maxDrop / G,
      fullContact: minR > 0 && maxPressureAngleDeg < 35 && maxDrop < G / 2,
    };
  }

  // The box is sized from the cam's swept circle: maxR plus clearance to the side walls, the table and the lid.
  // y values are heights above the table.
  function frameGeometry(rawSpec) {
    const spec = sanitizeSpec(rawSpec);
    const maxR = spec.baseR + spec.lift;
    const boxW = 2 * (maxR + BOX.clear);
    const axleY = Math.max(maxR + BOX.floor, BOX.crankArm + 6);
    const boxH = axleY + maxR + BOX.lidGap;
    return {
      maxR, boxW, boxD: BOX.depth, boxH, axleX: boxW / 2, axleY,
      crankArm: BOX.crankArm,
      crankClearance: axleY - BOX.crankArm,      // crank pin above the table at its lowest
      sideClearance: boxW / 2 - maxR,            // cam to each side wall
      floorClearance: axleY - maxR,              // cam to the table
      lidClearance: boxH - (axleY + maxR),       // cam to the lid
      rodLength: (boxH - (axleY + spec.baseR)) + ROD.standUp, // foot on the cam's lowest point to its top at rest
    };
  }

  // Lever angle (degrees, rising) when the rod has lifted L mm: the lever's lower edge, half mm below its pin line,
  // rests on the rod tip reach mm along. Solves -reach·sin φ + (L − half)·cos φ + half = 0.
  function leverAngle(lever, L) {
    const { reach: e, half: h } = lever;
    let phi = Math.atan2(L, e);
    for (let i = 0; i < 6; i++) {
      const f = -e * Math.sin(phi) + (L - h) * Math.cos(phi) + h;
      const df = -e * Math.cos(phi) - (L - h) * Math.sin(phi);
      phi -= f / df;
    }
    return phi * DEG;
  }

  // Polygon points round a circle, from angle a0 to a1 (degrees, anticlockwise, y up)
  function arcPts(cx, cy, r, a0, a1, n = 16) {
    const pts = [];
    for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) / DEG; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    return pts;
  }
  // Head on a torso: the circle meets the torso top at x0 and x1
  function headOnTorso(xl, xr, top, hx0, hx1, r) {
    const cx = (hx0 + hx1) / 2, dy = Math.sqrt(r * r - ((hx1 - hx0) / 2) ** 2), cy = top + dy;
    const a0 = Math.atan2(top - cy, hx1 - cx) * DEG, a1 = 180 - a0;
    return [[xl, 0], [xr, 0], [xr, top], ...arcPts(cx, cy, r, a0, a1 + 360 * (a1 < a0), 20), [xl, top]];
  }

  // Figure parts in mm. Body points are above the lid (y up) with x across from the rod; the body stands
  // behind the rod on a glue tab that folds back at y = 0. Lever points are lever-local: pin at the origin,
  // lower edge at y = −half, reaching over the rod at x = reach. A mirrored lever is the left wing.
  function figureShapes(motion) {
    const P = m => ROD.standUp + LEVERS[m].half; // pin height above the lid
    if (motion === 'nod') {
      const pin = [-LEVERS.nod.reach, P('nod')];
      return {
        body: { outline: [[-30, 0], [-2, 0], [-2, 8], [-5, 18], [-9, 24], [-9, pin[1] + 5], [-15, pin[1] + 5], [-15, 26], [-19, 24], [-27, 20], [-30, 12]], tab: [-30, -2], pins: [pin] },
        levers: [{ id: 'head', pin, mirror: false, outline: [[-6, -8], [18, -8], [28, -3], [18, 1], [16, 8], [6, 11], [-2, 10], [-6, 5]], eye: [9, 3] }],
      };
    }
    if (motion === 'flap') {
      const y = P('flap'), x = LEVERS.flap.pinX;
      const wing = [[-4, -4], [20, -4], [48, -1], [44, 4], [30, 6], [12, 6], [-4, 4]];
      return {
        body: { outline: headOnTorso(-9, 9, y + 6, -5, 5, 8), tab: [-9, 9], pins: [[-x, y], [x, y]] },
        levers: [{ id: 'wingR', pin: [x, y], mirror: false, outline: wing }, { id: 'wingL', pin: [-x, y], mirror: true, outline: wing }],
        tbar: { half: x + LEVERS.flap.reach },
      };
    }
    const pin = [-LEVERS.wave.reach, P('wave')];
    return {
      body: { outline: headOnTorso(-24, -6, pin[1] + 6, -20.5, -9.5, 9), tab: [-24, -6], pins: [pin] },
      levers: [{ id: 'arm', pin, mirror: false, outline: [...arcPts(-1, 0, 4, 90, 270, 8), ...arcPts(42, 0, 5, -125, 125, 16)] }],
    };
  }

  function bbox(pts) {
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  }

  function figurePose(rawSpec, thetaRad) {
    const spec = sanitizeSpec(rawSpec);
    const ev = evalCam(spec, thetaRad);
    const liftMm = spec.lift * ev.s;
    const lever = LEVERS[spec.motion];
    return {
      theta: ev.theta, normLift: ev.s, liftMm, pressureAngleDeg: ev.pressureAngleDeg,
      rodTop: ROD.standUp + liftMm,          // above the lid
      pinY: ROD.standUp + lever.half,        // the lever's pin, above the lid
      leverDeg: leverAngle(lever, liftMm),
      maxLeverDeg: leverAngle(lever, spec.lift),
    };
  }

  // Skyline packing: biggest parts first, each at the lowest spot where it fits (then leftmost),
  // trying both turns where a part allows one. parts: [{ id, w, h, turn }]. Returns placements and whether all fit.
  function packParts(parts, area, gap = 4) {
    const items = parts.map(p => ({ ...p })).sort((a, b) => b.w * b.h - a.w * a.h || Math.max(b.w, b.h) - Math.max(a.w, a.h));
    let sky = [{ x: 0, w: area.w + gap, y: 0 }]; // segments of the current top edge; each part reserves w + gap
    const placed = [];
    let fits = true, usedH = 0;
    const topAt = (x, w) => { let y = 0; for (const s of sky) if (s.x < x + w - 1e-9 && s.x + s.w > x + 1e-9) y = Math.max(y, s.y); return y; };
    for (const it of items) {
      let best = null;
      for (const rot of it.turn ? [0, 90] : [0]) {
        const bw = rot ? it.h : it.w, bh = rot ? it.w : it.h;
        for (const s of sky) {
          const x = s.x;
          if (x + bw > area.w + 1e-9) continue;
          const y = topAt(x, bw + gap);
          const score = y + bh;
          if (!best || score < best.score - 1e-9 || (Math.abs(score - best.score) < 1e-9 && x < best.x)) best = { x, y, bw, bh, rot, score };
        }
      }
      if (!best) { fits = false; continue; }
      const { x, y, bw, bh } = best, top = y + bh + gap, x1 = x + bw + gap;
      const next = [];
      for (const s of sky) {
        if (s.x + s.w <= x + 1e-9 || s.x >= x1 - 1e-9) { next.push(s); continue; }
        if (s.x < x) next.push({ x: s.x, w: x - s.x, y: s.y });
        if (s.x + s.w > x1) next.push({ x: x1, w: s.x + s.w - x1, y: s.y });
      }
      next.push({ x, w: x1 - x, y: top });
      sky = next.sort((a, b) => a.x - b.x);
      usedH = Math.max(usedH, y + bh);
      placed.push({ id: it.id, x: area.x + x, y: area.y + y, w: bw, h: bh, rot: best.rot, pw: it.w, ph: it.h });
    }
    return { placed, fits: fits && usedH <= area.h + 1e-9, usedH };
  }

  // Part sizes on the sheet (mm), before any turn. The page draws each part in a box of this size.
  function partSizes(rawSpec) {
    const spec = sanitizeSpec(rawSpec);
    const g = frameGeometry(spec);
    const prof = sampleCamProfile(spec, 180);
    const camW = prof.bounds.x1 - prof.bounds.x0, camH = prof.bounds.y1 - prof.bounds.y0;
    const tab = 8, lidTab = 7;
    const parts = [
      { id: 'front', w: g.boxW, h: g.boxH + tab, turn: true },
      { id: 'back', w: g.boxW, h: g.boxH + tab, turn: true },
      { id: 'side1', w: g.boxD + 2 * tab, h: g.boxH, turn: true },
      { id: 'side2', w: g.boxD + 2 * tab, h: g.boxH, turn: true },
      { id: 'lid', w: g.boxW, h: g.boxD + 2 * lidTab, turn: true },
      { id: 'camA', w: camW + 2, h: camH + 8, turn: false },
      { id: 'camB', w: camW + 2, h: camH + 8, turn: false },
      { id: 'bridge', w: 56, h: 10, turn: true },
      { id: 'crank', w: g.crankArm + 12, h: 12, turn: true },
      { id: 'feet', w: 2 * (2 * ROD.footR) + 4, h: 2 * ROD.footR + 5, turn: true },
    ];
    const fig = figureShapes(spec.motion);
    const bb = bbox(fig.body.outline);
    parts.push({ id: 'body', w: bb.x1 - bb.x0 + 2, h: bb.y1 + 8 + 6, turn: true });
    for (const lv of fig.levers) { const b = bbox(lv.outline); parts.push({ id: lv.id, w: b.x1 - b.x0 + 2, h: b.y1 - b.y0 + 6, turn: true }); }
    if (fig.tbar) parts.push({ id: 'tbar', w: 2 * fig.tbar.half + 2, h: 14, turn: true });
    return parts;
  }

  const SHEET = Object.freeze({ margin: 10, header: 14, footer: 20, contentW: 190 });

  function sheetLayout(rawSpec) {
    const spec = sanitizeSpec(rawSpec);
    const [PW, PH] = PAPERS[spec.paper];
    const x = (PW - SHEET.contentW) / 2;
    const area = { x, y: SHEET.margin + SHEET.header, w: SHEET.contentW, h: PH - 2 * SHEET.margin - SHEET.header - SHEET.footer };
    return { PW, PH, area, ...packParts(partSizes(spec), area) };
  }

  return {
    TAU, PAPERS, MOTIONS, LAWS, LIMITS, DEFAULTS, BOX, HOLE, ROD, LEVERS, SHEET,
    sanitizeSpec, encodeHash, decodeHash, evalSegment, evalCam, followerAccel, sampleCamProfile,
    frameGeometry, leverAngle, figurePose, figureShapes, bbox, packParts, partSizes, sheetLayout,
  };
}));

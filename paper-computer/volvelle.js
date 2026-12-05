(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.PaperComputer = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TAU = Math.PI * 2;
  const RAD = Math.PI / 180;
  const PAPERS = Object.freeze({
    A4: [210, 297],
    Letter: [215.9, 279.4],
  });

  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  // Spencer (1971) solar ephemeris for Equation of Time (minutes) and declination (deg)
  function ephemeris(doy) {
    const g = TAU * (clamp(doy, 1, 365) - 1) / 365;
    const declRad = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g)
      - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
      - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    const eotMin = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g)
      - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    return { declDeg: (declRad * 180) / Math.PI, eotMin };
  }

  function monthEotItems() {
    const months = [
      ['JAN', 15], ['FEB', 46], ['MAR', 74], ['APR', 105],
      ['MAY', 135], ['JUN', 166], ['JUL', 196], ['AUG', 227],
      ['SEP', 258], ['OCT', 288], ['NOV', 319], ['DEC', 349],
    ];
    return months.map(([m, doy]) => {
      const { declDeg, eotMin } = ephemeris(doy);
      const eotStr = `${eotMin >= 0 ? '+' : '−'}${Math.abs(eotMin).toFixed(0)}m`;
      const declStr = `${declDeg >= 0 ? '+' : '−'}${Math.abs(declDeg).toFixed(0)}°`;
      return { label: m, sub: `${eotStr} · ${declStr}`, eotMin, declDeg };
    });
  }

  const BRIGHT_STARS = [
    { label: 'POLARIS', deg: (2.53 / 24) * 360, sub: 'UMi' },
    { label: 'CAPELLA', deg: (5.28 / 24) * 360, sub: 'Aur' },
    { label: 'RIGEL', deg: (5.24 / 24) * 360, sub: 'Ori' },
    { label: 'BETELGEUSE', deg: (5.92 / 24) * 360, sub: 'Ori' },
    { label: 'SIRIUS', deg: (6.75 / 24) * 360, sub: 'CMa' },
    { label: 'PROCYON', deg: (7.65 / 24) * 360, sub: 'CMi' },
    { label: 'SPICA', deg: (13.42 / 24) * 360, sub: 'Vir' },
    { label: 'ARCTURUS', deg: (14.26 / 24) * 360, sub: 'Boo' },
    { label: 'ANTARES', deg: (16.49 / 24) * 360, sub: 'Sco' },
    { label: 'VEGA', deg: (18.62 / 24) * 360, sub: 'Lyr' },
    { label: 'ALTAIR', deg: (19.85 / 24) * 360, sub: 'Aql' },
    { label: 'DENEB', deg: (20.69 / 24) * 360, sub: 'Cyg' },
  ];

  const PRESETS = {
    moon: {
      id: 'moon',
      title: 'Moon Dial',
      subtitle: '29.53-day lunar phase & rise/set computer',
      paper: 'A4',
      baseR: 68,
      topR: 48,
      rivetR: 2,
      baseRings: [
        { type: 'linear', rInner: 50, rOuter: 66, min: 0, max: 29.53, step: 1, majorEvery: 5, unit: 'd', label: 'LUNAR AGE (DAYS)' },
        {
          type: 'discrete', rInner: 33, rOuter: 46,
          items: [
            { label: 'NEW', sub: '0d' },
            { label: 'WAX CR', sub: '4d' },
            { label: '1ST Q', sub: '7d' },
            { label: 'WAX GIB', sub: '11d' },
            { label: 'FULL', sub: '15d' },
            { label: 'WAN GIB', sub: '18d' },
            { label: '3RD Q', sub: '22d' },
            { label: 'WAN CR', sub: '26d' },
          ],
        },
      ],
      topRings: [
        { type: 'linear', rInner: 18, rOuter: 31, min: 0, max: 24, step: 1, majorEvery: 3, unit: 'h', label: 'LOCAL HOUR' },
      ],
      windows: [
        { rInner: 33, rOuter: 46, centerDeg: 0, spanDeg: 38, label: 'PHASE' },
      ],
      pointers: [
        { deg: 0, label: 'HIGH' },
        { deg: 90, label: 'SET' },
        { deg: 270, label: 'RISE' },
      ],
    },
    star: {
      id: 'star',
      title: 'Star Wheel',
      subtitle: 'Planisphere of bright J2000 stars & sidereal time',
      paper: 'A4',
      baseR: 68,
      topR: 48,
      rivetR: 2,
      baseRings: [
        {
          type: 'discrete', rInner: 50, rOuter: 66,
          items: ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'].map(m => ({ label: m })),
        },
        { type: 'discrete', rInner: 26, rOuter: 46, items: BRIGHT_STARS },
      ],
      topRings: [
        { type: 'linear', rInner: 14, rOuter: 24, min: 0, max: 24, step: 1, majorEvery: 4, unit: 'h', label: 'SIDEREAL' },
      ],
      windows: [
        { rInner: 26, rOuter: 46, centerDeg: 0, spanDeg: 130, label: 'VISIBLE SKY' },
      ],
      pointers: [{ deg: 0, label: 'MERIDIAN' }],
    },
    hour: {
      id: 'hour',
      title: 'Shared Hour',
      subtitle: '24-hour world clock & 09–17 work-window dial',
      paper: 'A4',
      baseR: 68,
      topR: 48,
      rivetR: 2,
      baseRings: [
        { type: 'linear', rInner: 50, rOuter: 66, min: 0, max: 24, step: 1, majorEvery: 2, unit: 'h', label: 'UTC HOUR' },
        {
          type: 'discrete', rInner: 30, rOuter: 46,
          items: [
            { label: 'UTC', deg: 0, sub: '+0' },
            { label: 'WAW', deg: (1 / 24) * 360, sub: '+1' },
            { label: 'IST', deg: (5.5 / 24) * 360, sub: '+5:30' },
            { label: 'TYO', deg: (9 / 24) * 360, sub: '+9' },
            { label: 'SYD', deg: (10 / 24) * 360, sub: '+10' },
            { label: 'SFO', deg: (16 / 24) * 360, sub: '−8' },
            { label: 'NYC', deg: (19 / 24) * 360, sub: '−5' },
          ],
        },
      ],
      topRings: [
        { type: 'linear', rInner: 14, rOuter: 27, min: 0, max: 24, step: 1, majorEvery: 3, unit: 'h', label: 'LOCAL' },
      ],
      windows: [
        { rInner: 30, rOuter: 46, centerDeg: 0, spanDeg: 120, label: '09–17 WORK' },
      ],
      pointers: [{ deg: 0, label: 'NOON' }],
    },
    unit: {
      id: 'unit',
      title: 'Unit Wheel',
      subtitle: 'Base-10 circular slide rule with metric conversions',
      paper: 'A4',
      baseR: 68,
      topR: 48,
      rivetR: 2,
      baseRings: [
        { type: 'log', rInner: 49, rOuter: 66, min: 1, max: 10, label: 'D SCALE (OUTER)' },
        {
          type: 'discrete', rInner: 33, rOuter: 45,
          items: [
            { label: 'KM/MI', deg: Math.log10(1.6093) * 360, sub: '1.61' },
            { label: 'KG/LB', deg: Math.log10(2.2046) * 360, sub: '2.20' },
            { label: 'CM/IN', deg: Math.log10(2.54) * 360, sub: '2.54' },
            { label: 'L/GAL', deg: Math.log10(3.7854) * 360, sub: '3.79' },
            { label: 'M/FT', deg: Math.log10(3.2808) * 360, sub: '3.28' },
          ],
        },
      ],
      topRings: [
        { type: 'log', rInner: 22, rOuter: 32, min: 1, max: 10, label: 'C SCALE (INNER)' },
      ],
      windows: [
        { rInner: 33, rOuter: 45, centerDeg: 0, spanDeg: 42, label: 'FACTOR' },
      ],
      pointers: [{ deg: 0, label: 'INDEX 1' }],
    },
    cocktail: {
      id: 'cocktail',
      title: 'Cocktail Wheel',
      subtitle: '12 classic ratios revealed through the dial window',
      paper: 'A4',
      baseR: 68,
      topR: 48,
      rivetR: 2,
      baseRings: [
        {
          type: 'discrete', rInner: 50, rOuter: 66,
          items: [
            'NEGRONI', 'DAIQUIRI', 'MARGARITA', 'OLD FASH',
            'MARTINI', 'WHISKEY SR', 'MANHATTAN', 'GIMLET',
            'BOULEVARD', 'LAST WORD', 'PAPER PL', 'MOJITO',
          ].map(label => ({ label })),
        },
        {
          type: 'discrete', rInner: 28, rOuter: 46,
          items: [
            '1:1:1', '2:1:.75', '2:1:.75', '2:.25:2d',
            '2.5:.5', '2:.75:.75', '2:1:2d', '2:.75:.75',
            '1.5:1:1', '1:1:1:1', '1:1:1:1', '2:1:.75',
          ].map(label => ({ label })),
        },
      ],
      topRings: [
        { type: 'discrete', rInner: 14, rOuter: 25, items: ['SPIRIT', 'CITRUS', 'SWEET', 'BITTER'].map(label => ({ label })) },
      ],
      windows: [
        { rInner: 28, rOuter: 46, centerDeg: 0, spanDeg: 32, label: 'RATIO' },
      ],
      pointers: [{ deg: 0, label: 'RECIPE' }],
    },
    eot: {
      id: 'eot',
      title: 'Equation of Time',
      subtitle: 'Solar vs. clock time & declination across the year',
      paper: 'A4',
      baseR: 68,
      topR: 48,
      rivetR: 2,
      baseRings: [
        {
          type: 'discrete', rInner: 50, rOuter: 66,
          items: ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'].map(m => ({ label: m })),
        },
        {
          type: 'discrete', rInner: 28, rOuter: 46,
          items: monthEotItems().map(x => ({ label: x.sub, eotMin: x.eotMin, declDeg: x.declDeg })),
        },
      ],
      topRings: [
        { type: 'linear', rInner: 14, rOuter: 25, min: 0, max: 12, step: 1, majorEvery: 3, unit: '', label: 'MONTH' },
      ],
      windows: [
        { rInner: 28, rOuter: 46, centerDeg: 0, spanDeg: 38, label: 'EOT · DECL' },
      ],
      pointers: [{ deg: 0, label: 'DATE' }],
    },
  };

  function validateSpec(raw) {
    const errors = [];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, errors: ['Spec must be a JSON object.'], spec: null };
    }
    const baseR = Number(raw.baseR ?? 68);
    const topR = Number(raw.topR ?? 48);
    const rivetR = Number(raw.rivetR ?? 2);
    const paper = Object.prototype.hasOwnProperty.call(PAPERS, raw.paper) ? raw.paper : 'A4';

    if (!Number.isFinite(baseR) || baseR < 40 || baseR > 72) errors.push('baseR must be between 40 and 72 mm.');
    if (!Number.isFinite(topR) || topR < 24 || topR >= baseR - 6) errors.push('topR must be between 24 and baseR - 6.');
    if (!Number.isFinite(rivetR) || rivetR < 1.5 || rivetR > 5) errors.push('rivetR must be between 1.5 and 5 mm.');

    const baseRings = Array.isArray(raw.baseRings) ? raw.baseRings : [];
    const topRings = Array.isArray(raw.topRings) ? raw.topRings : [];
    const windows = Array.isArray(raw.windows) ? raw.windows : [];
    const pointers = Array.isArray(raw.pointers) ? raw.pointers : [];

    for (const [group, list, maxR] of [['baseRings', baseRings, baseR], ['topRings', topRings, topR]]) {
      list.forEach((r, idx) => {
        if (!r || typeof r !== 'object') { errors.push(`${group}[${idx}] must be an object.`); return; }
        const ri = Number(r.rInner), ro = Number(r.rOuter);
        if (!Number.isFinite(ri) || !Number.isFinite(ro) || ri < rivetR + 3 || ro > maxR || ri >= ro - 3) {
          errors.push(`${group}[${idx}] radii (${ri}..${ro}) must fit inside [${rivetR + 3}, ${maxR}].`);
        }
        if (!['linear', 'log', 'discrete'].includes(r.type)) {
          errors.push(`${group}[${idx}].type must be linear, log, or discrete.`);
        }
      });
    }

    windows.forEach((w, idx) => {
      if (!w || typeof w !== 'object') { errors.push(`windows[${idx}] must be an object.`); return; }
      const ri = Number(w.rInner), ro = Number(w.rOuter);
      if (!Number.isFinite(ri) || !Number.isFinite(ro) || ri < rivetR + 4 || ro > topR - 1 || ri >= ro) {
        errors.push(`windows[${idx}] radii (${ri}..${ro}) must fit inside top disc [${rivetR + 4}, ${topR - 1}].`);
      }
    });

    const clean = {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 32) : 'custom',
      title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 48) : 'Custom Wheel',
      subtitle: typeof raw.subtitle === 'string' ? raw.subtitle.trim().slice(0, 96) : '',
      paper,
      baseR,
      topR,
      rivetR,
      baseRings,
      topRings,
      windows,
      pointers,
    };

    return { ok: errors.length === 0, errors, spec: clean };
  }

  function parseCustomSpec(jsonStr) {
    try {
      const parsed = JSON.parse(String(jsonStr || ''));
      return validateSpec(parsed);
    } catch (e) {
      return { ok: false, errors: [`Invalid JSON: ${e.message}`], spec: null };
    }
  }

  function makeCustomScaleSpec(opts) {
    const o = opts || {};
    const scale = o.scale === 'log' ? 'log' : 'linear';
    const min = scale === 'log' ? 1 : (Number.isFinite(Number(o.min)) ? Number(o.min) : 0);
    const max = scale === 'log' ? 10 : (Number.isFinite(Number(o.max)) && Number(o.max) > min ? Number(o.max) : min + 100);
    const unit = typeof o.unit === 'string' ? o.unit.trim().slice(0, 8) : '';
    const title = typeof o.title === 'string' && o.title.trim() ? o.title.trim().slice(0, 40) : 'Custom Scale';
    const paper = Object.prototype.hasOwnProperty.call(PAPERS, o.paper) ? o.paper : 'A4';
    const step = scale === 'linear' ? Math.max(1, (max - min) / 24) : 1;

    return validateSpec({
      id: 'custom',
      title,
      subtitle: `${scale === 'log' ? 'Base-10 log' : 'Linear'} scale (${min}–${max}${unit ? ' ' + unit : ''})`,
      paper,
      baseR: 68,
      topR: 48,
      rivetR: 2,
      baseRings: [
        { type: scale, rInner: 50, rOuter: 66, min, max, step, majorEvery: 2, unit, label: 'OUTER' },
      ],
      topRings: [
        { type: scale, rInner: 22, rOuter: 45, min, max, step, majorEvery: 2, unit, label: 'INNER' },
      ],
      windows: [],
      pointers: [{ deg: 0, label: 'READ' }],
    }).spec;
  }

  function encodeHash(state) {
    const paper = Object.prototype.hasOwnProperty.call(PAPERS, state.paper) ? state.paper : 'A4';
    const angle = Math.round(((Number(state.angleDeg) || 0) % 360 + 360) % 360);
    if (state.preset && PRESETS[state.preset]) {
      return `#${state.preset},${paper},${angle}`;
    }
    const json = JSON.stringify(state.spec || PRESETS.moon);
    const b64 = typeof Buffer !== 'undefined'
      ? Buffer.from(json, 'utf8').toString('base64url')
      : btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return `#custom:${paper}:${angle}:${b64}`;
  }

  function decodeHash(hashStr) {
    const raw = String(hashStr || '').replace(/^#/, '').trim();
    if (!raw) return { preset: 'moon', paper: 'A4', angleDeg: 30, spec: PRESETS.moon };
    if (raw.startsWith('custom:')) {
      const parts = raw.split(':');
      const paper = Object.prototype.hasOwnProperty.call(PAPERS, parts[1]) ? parts[1] : 'A4';
      const angleDeg = Number.isFinite(Number(parts[2])) ? ((Number(parts[2]) % 360) + 360) % 360 : 0;
      try {
        const b64 = parts.slice(3).join(':');
        const json = typeof Buffer !== 'undefined'
          ? Buffer.from(b64, 'base64url').toString('utf8')
          : decodeURIComponent(escape(atob(b64.replace(/-/g, '+').replace(/_/g, '/'))));
        const res = parseCustomSpec(json);
        if (res.ok) return { preset: null, paper, angleDeg, spec: { ...res.spec, paper } };
      } catch {}
    }
    const parts = raw.split(',');
    const preset = PRESETS[parts[0]] ? parts[0] : 'moon';
    const paper = Object.prototype.hasOwnProperty.call(PAPERS, parts[1]) ? parts[1] : 'A4';
    const angleDeg = Number.isFinite(Number(parts[2])) ? ((Number(parts[2]) % 360) + 360) % 360 : 30;
    return { preset, paper, angleDeg, spec: { ...PRESETS[preset], paper } };
  }

  /* ---------- Ring & Arc SVG Rendering ---------- */
  function polar(cx, cy, r, deg) {
    const a = (deg - 90) * RAD;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  }

  function arcPath(cx, cy, r, startDeg, endDeg) {
    const [x1, y1] = polar(cx, cy, r, startDeg);
    const [x2, y2] = polar(cx, cy, r, endDeg);
    const large = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
    return `M${x1.toFixed(2)},${y1.toFixed(2)} A${r.toFixed(2)},${r.toFixed(2)} 0 ${large} 1 ${x2.toFixed(2)},${y2.toFixed(2)}`;
  }

  function annularSectorPath(cx, cy, rIn, rOut, centerDeg, spanDeg) {
    const a0 = centerDeg - spanDeg / 2;
    const a1 = centerDeg + spanDeg / 2;
    const [ox0, oy0] = polar(cx, cy, rOut, a0);
    const [ox1, oy1] = polar(cx, cy, rOut, a1);
    const [ix1, iy1] = polar(cx, cy, rIn, a1);
    const [ix0, iy0] = polar(cx, cy, rIn, a0);
    const large = spanDeg > 180 ? 1 : 0;
    return `M${ox0.toFixed(2)},${oy0.toFixed(2)} A${rOut},${rOut} 0 ${large} 1 ${ox1.toFixed(2)},${oy1.toFixed(2)} L${ix1.toFixed(2)},${iy1.toFixed(2)} A${rIn},${rIn} 0 ${large} 0 ${ix0.toFixed(2)},${iy0.toFixed(2)} Z`;
  }

  function renderRingTicksAndLabels(ring, cx, cy, scale, strokeW, fontSize) {
    const out = [];
    const rIn = ring.rInner * scale;
    const rOut = ring.rOuter * scale;
    const rMid = (rIn + rOut) * 0.52;
    out.push(`<circle cx="${cx}" cy="${cy}" r="${rIn.toFixed(2)}" fill="none" stroke="#111" stroke-width="${(strokeW * 0.6).toFixed(2)}" stroke-opacity=".35"/>`);

    if (ring.type === 'linear') {
      const span = ring.max - ring.min;
      const step = Math.max(0.1, ring.step || span / 12);
      const count = Math.min(120, Math.round(span / step));
      const majorEvery = Math.max(1, ring.majorEvery || 2);
      for (let i = 0; i < count; i++) {
        const val = ring.min + i * step;
        const deg = (i / count) * 360;
        const isMaj = i % majorEvery === 0;
        const tIn = isMaj ? rOut - (rOut - rIn) * 0.42 : rOut - (rOut - rIn) * 0.22;
        const [x1, y1] = polar(cx, cy, tIn, deg);
        const [x2, y2] = polar(cx, cy, rOut, deg);
        out.push(`<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="#111" stroke-width="${(isMaj ? strokeW : strokeW * 0.55).toFixed(2)}"/>`);
        if (isMaj) {
          const [lx, ly] = polar(cx, cy, rIn + (rOut - rIn) * 0.34, deg);
          const lbl = Number.isInteger(val) ? String(val) : val.toFixed(1);
          out.push(`<text x="${lx.toFixed(2)}" y="${ly.toFixed(2)}" font-family="Space Mono, monospace" font-size="${fontSize.toFixed(2)}" font-weight="700" text-anchor="middle" dominant-baseline="central" transform="rotate(${deg.toFixed(1)} ${lx.toFixed(2)} ${ly.toFixed(2)})" fill="#111">${esc(lbl)}</text>`);
        }
      }
    } else if (ring.type === 'log') {
      for (let v = 10; v < 100; v += 2) {
        const val = v / 10;
        const deg = Math.log10(val) * 360;
        const isMaj = v % 10 === 0;
        const tIn = isMaj ? rOut - (rOut - rIn) * 0.45 : rOut - (rOut - rIn) * 0.22;
        const [x1, y1] = polar(cx, cy, tIn, deg);
        const [x2, y2] = polar(cx, cy, rOut, deg);
        out.push(`<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="#111" stroke-width="${(isMaj ? strokeW : strokeW * 0.5).toFixed(2)}"/>`);
        if (isMaj) {
          const [lx, ly] = polar(cx, cy, rIn + (rOut - rIn) * 0.34, deg);
          out.push(`<text x="${lx.toFixed(2)}" y="${ly.toFixed(2)}" font-family="Space Mono, monospace" font-size="${fontSize.toFixed(2)}" font-weight="700" text-anchor="middle" dominant-baseline="central" transform="rotate(${deg.toFixed(1)} ${lx.toFixed(2)} ${ly.toFixed(2)})" fill="#111">${Math.round(val)}</text>`);
        }
      }
    } else if (ring.type === 'discrete' && Array.isArray(ring.items)) {
      const n = Math.max(1, ring.items.length);
      ring.items.forEach((item, i) => {
        const deg = Number.isFinite(item.deg) ? item.deg : (i / n) * 360;
        const [x1, y1] = polar(cx, cy, rOut - (rOut - rIn) * 0.28, deg);
        const [x2, y2] = polar(cx, cy, rOut, deg);
        out.push(`<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="#c2210b" stroke-width="${(strokeW * 0.85).toFixed(2)}"/>`);
        const [lx, ly] = polar(cx, cy, rMid, deg);
        out.push(`<text x="${lx.toFixed(2)}" y="${ly.toFixed(2)}" font-family="Space Mono, monospace" font-size="${(fontSize * 0.88).toFixed(2)}" font-weight="700" text-anchor="middle" dominant-baseline="central" transform="rotate(${deg.toFixed(1)} ${lx.toFixed(2)} ${ly.toFixed(2)})" fill="#111">${esc(item.label)}</text>`);
      });
    }
    return out.join('');
  }

  function buildAssemblySVG(rawSpec, angleDeg) {
    const spec = validateSpec(rawSpec).spec || PRESETS.moon;
    const ang = ((Number(angleDeg) || 0) % 360 + 360) % 360;
    const W = 720, H = 520, cx = 360, cy = 264;
    const S = 3.2; // px per mm

    const baseContent = spec.baseRings.map(r => renderRingTicksAndLabels(r, cx, cy, S, 1.4, 9.5)).join('');
    const topContent = spec.topRings.map(r => renderRingTicksAndLabels(r, cx, cy, S, 1.3, 8.8)).join('');

    const winMasks = spec.windows.map(w =>
      `<path d="${annularSectorPath(cx, cy, w.rInner * S, w.rOuter * S, w.centerDeg, w.spanDeg)}" fill="#000"/>`
    ).join('');
    const winStrokes = spec.windows.map(w =>
      `<path d="${annularSectorPath(cx, cy, w.rInner * S, w.rOuter * S, w.centerDeg, w.spanDeg)}" fill="none" stroke="#c2210b" stroke-width="2"/>`
    ).join('');

    const ptrs = spec.pointers.map(p => {
      const [px, py] = polar(cx, cy, spec.topR * S + 4, p.deg);
      const [ix, iy] = polar(cx, cy, spec.topR * S - 6, p.deg);
      return `<line x1="${ix.toFixed(1)}" y1="${iy.toFixed(1)}" x2="${px.toFixed(1)}" y2="${py.toFixed(1)}" stroke="#c2210b" stroke-width="2.5"/>`;
    }).join('');

    const aria = `${spec.title} paper computer volvelle rotated to ${Math.round(ang)} degrees.`;
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aria)}">
      <defs>
        <mask id="topWinMask">
          <rect x="0" y="0" width="${W}" height="${H}" fill="#fff"/>
          ${winMasks}
        </mask>
      </defs>
      <rect x="0" y="0" width="${W}" height="${H}" fill="#fbfaf6"/>
      <text x="24" y="30" font-family="Space Mono, monospace" font-size="12" font-weight="700" fill="#111">${esc(spec.title.toUpperCase())}</text>
      <text x="${W - 24}" y="30" text-anchor="end" font-family="Space Mono, monospace" font-size="11" fill="#57544f">${esc(spec.subtitle)}</text>

      <circle cx="${cx}" cy="${cy}" r="${(spec.baseR * S).toFixed(1)}" fill="#e9e6df" fill-opacity=".45" stroke="#111" stroke-width="2.5"/>
      ${baseContent}

      <g transform="rotate(${ang.toFixed(1)} ${cx} ${cy})">
        <circle cx="${cx}" cy="${cy}" r="${(spec.topR * S).toFixed(1)}" fill="#fbfaf6" stroke="#111" stroke-width="2.2" mask="url(#topWinMask)"/>
        ${winStrokes}
        ${topContent}
        ${ptrs}
      </g>

      <circle cx="${cx}" cy="${cy}" r="${(spec.rivetR * S + 3).toFixed(1)}" fill="#c2210b" stroke="#111" stroke-width="2"/>
      <circle cx="${cx}" cy="${cy}" r="2.2" fill="#fbfaf6"/>
      <text x="${cx}" y="${H - 18}" text-anchor="middle" font-family="Space Mono, monospace" font-size="11" fill="#57544f">DRAG THE TOP DISC OR SCRUB ROTATION (${Math.round(ang)}°) · RIVET CENTER Ø ${(spec.rivetR * 2).toFixed(0)}MM</text>
    </svg>`;
  }

  function buildPrintSheetSVG(rawSpec) {
    const spec = validateSpec(rawSpec).spec || PRESETS.moon;
    const [PW, PH] = PAPERS[spec.paper] || PAPERS.A4;
    const M = 10;

    // Two discs stacked vertically: fits cleanly inside 279.4mm Letter & 297mm A4
    const cx = PW / 2;
    const baseCy = 88; // 88 - 68 = 20mm top, 88 + 68 = 156mm bottom
    const topCy = 210; // 210 - 48 = 162mm top, 210 + 48 = 258mm bottom

    const cut = [];
    const fold = [];
    const windows = [];
    const labels = [];

    // Header & 50mm calibration
    labels.push(`<text x="${M}" y="12" font-family="Space Mono, monospace" font-size="3.4" font-weight="700" fill="#111">THE PAPER COMPUTER · ${esc(spec.title.toUpperCase())}</text>`);
    labels.push(`<text x="${PW - M}" y="12" text-anchor="end" font-family="Space Mono, monospace" font-size="2.6" fill="#111">${spec.paper} 1:1 MM</text>`);
    cut.push(`<path d="M${M},16 h50 M${M},14.5 v3 M${M + 50},14.5 v3" fill="none" stroke="#111" stroke-width="0.35"/>`);
    labels.push(`<text x="${M + 52}" y="17" font-family="Space Mono, monospace" font-size="2.2" fill="#111">50 MM SCALE CHECK</text>`);

    // 1. Base disc
    cut.push(`<circle cx="${cx}" cy="${baseCy}" r="${spec.baseR}" fill="none" stroke="#111" stroke-width="0.4"/>`);
    cut.push(`<circle cx="${cx}" cy="${baseCy}" r="${spec.rivetR}" fill="none" stroke="#111" stroke-width="0.35"/>`);
    fold.push(`<path d="M${cx - 5},${baseCy} h10 M${cx},${baseCy - 5} v10" stroke="#57544f" stroke-width="0.25"/>`);
    labels.push(spec.baseRings.map(r => renderRingTicksAndLabels(r, cx, baseCy, 1, 0.3, 2.5)).join(''));
    labels.push(`<text x="${cx}" y="${baseCy - 4}" text-anchor="middle" font-family="Space Mono, monospace" font-size="2.4" font-weight="700" fill="#111">1. BASE DISC</text>`);

    // 2. Top disc + window cutouts
    cut.push(`<circle cx="${cx}" cy="${topCy}" r="${spec.topR}" fill="none" stroke="#111" stroke-width="0.4"/>`);
    cut.push(`<circle cx="${cx}" cy="${topCy}" r="${spec.rivetR}" fill="none" stroke="#111" stroke-width="0.35"/>`);
    fold.push(`<path d="M${cx - 5},${topCy} h10 M${cx},${topCy - 5} v10" stroke="#57544f" stroke-width="0.25"/>`);
    spec.windows.forEach(w => {
      windows.push(`<path d="${annularSectorPath(cx, topCy, w.rInner, w.rOuter, w.centerDeg, w.spanDeg)}" fill="none" stroke="#111" stroke-width="0.4"/>`);
    });
    labels.push(spec.topRings.map(r => renderRingTicksAndLabels(r, cx, topCy, 1, 0.3, 2.3)).join(''));
    labels.push(`<text x="${cx}" y="${topCy - 4}" text-anchor="middle" font-family="Space Mono, monospace" font-size="2.4" font-weight="700" fill="#111">2. TOP DISC</text>`);

    // Assembly guide at bottom (inside 279.4mm Letter)
    const gy = PH - 13;
    labels.push(`<text x="${M}" y="${gy}" font-family="Space Mono, monospace" font-size="2.3" font-weight="700" fill="#111">ASSEMBLY: 1. Cut Base &amp; Top discs + inner windows. 2. Stack Top on Base and fasten center Ø ${(spec.rivetR * 2).toFixed(0)}mm holes with a brass brad.</text>`);

    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${PW}mm" height="${PH}mm" viewBox="0 0 ${PW} ${PH}" role="img" aria-label="Printable ${spec.paper} sheet for ${esc(spec.title)}">
      <rect x="0" y="0" width="${PW}" height="${PH}" fill="#fbfaf6"/>
      <g id="layer-cut" inkscape:groupmode="layer" inkscape:label="1 cut">${cut.join('')}</g>
      <g id="layer-fold" inkscape:groupmode="layer" inkscape:label="2 fold">${fold.join('')}</g>
      <g id="layer-windows" inkscape:groupmode="layer" inkscape:label="3 windows">${windows.join('')}</g>
      <g id="layer-labels" inkscape:groupmode="layer" inkscape:label="4 labels">${labels.join('')}</g>
    </svg>`;
  }

  return {
    PAPERS,
    PRESETS,
    BRIGHT_STARS,
    ephemeris,
    validateSpec,
    parseCustomSpec,
    makeCustomScaleSpec,
    encodeHash,
    decodeHash,
    buildAssemblySVG,
    buildPrintSheetSVG,
  };
}));

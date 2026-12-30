// Poster Machine: ink plates. Separates a poster into one 1-bit plate per ink, proofs the plates as a riso or
// screen print (drum colours, paper grain, misregistration, trapping, halftoned tints) and lays out the films.
// Needs posters.js (choose, frame, draw, W, H) loaded first.
//
// How the separation works: the poster is drawn a second time with its palette swapped for key colours: paper
// black, and each ink on its own RGB channel. Canvas blends those linearly, so every channel of every pixel is
// that ink's exact coverage, anti-aliased edges and the grid layout's 18% lines included.

const PRESS = (() => {
  // Riso's standard drums, as screen approximations (risograph community swatches, not a colour-managed match)
  const RISO = [
    ['Black', '#000000'], ['Burgundy', '#914e72'], ['Blue', '#0078bf'], ['Green', '#00a95c'], ['Medium Blue', '#3255a4'],
    ['Bright Red', '#f15060'], ['Federal Blue', '#3d5588'], ['Purple', '#765ba7'], ['Teal', '#00838a'], ['Flat Gold', '#bb8b41'],
    ['Hunter Green', '#407060'], ['Red', '#ff665e'], ['Brown', '#925f52'], ['Yellow', '#ffe800'], ['Marine Red', '#d2515e'],
    ['Orange', '#ff6c2f'], ['Fluorescent Pink', '#ff48b0'], ['Light Gray', '#88898a'], ['Fluorescent Orange', '#ff7477'],
    ['Cornflower', '#62a8e5'], ['Aqua', '#5ec8e5'], ['Mint', '#82d8d5'], ['Kelly Green', '#67b346'], ['Sunflower', '#ffb511'],
    ['Scarlet', '#f65058'], ['Lake', '#235ba8'], ['Indigo', '#484d7a'], ['Moss', '#68724d'], ['Fluorescent Green', '#44d62c'],
    ['Light Lime', '#e3ed55'], ['Violet', '#9d7ad2'], ['Orchid', '#aa60bf'],
  ];
  const KEYS = ['#ff0000', '#00ff00', '#0000ff'];
  const ANGLES = [75, 15, 45];          // screen angle per plate in print order; the darkest ink (often black) last at 45°
  const LPI = 40;                       // tints are screened at 40 lines per inch at the printed size
  const SIZES = { A4: { page: [210, 297] }, A3: { page: [297, 420] } };
  const MARGIN = 14;                    // mm between the page edge and the trim, room for marks and the slug
  // The poster's trim on a page: page width minus the margins, height from the poster's 1:√2
  const trimOf = size => { const [pw, ph] = SIZES[size].page, w = pw - 2 * MARGIN, h = w * H / W; return { w, h, pw, ph, x: MARGIN, y: (ph - h) / 2 }; };

  const hexRgb = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  function lab(hex) {
    const [r, g, b] = hexRgb(hex).map(c => { c /= 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
    const f = t => t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
    const fx = f((r * .4124 + g * .3576 + b * .1805) / .95047), fy = f(r * .2126 + g * .7152 + b * .0722), fz = f((r * .0193 + g * .1192 + b * .9505) / 1.08883);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }
  const dE = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const RISO_LAB = RISO.map(([name, hex]) => ({ name, hex, lab: lab(hex) }));
  const nearestDrum = l => RISO_LAB.reduce((best, d) => { const e = dE(l, d.lab); return e < best.dE ? { name: d.name, hex: d.hex, dE: e } : best; }, { dE: Infinity });

  // The press job for one poster: its paper, its plates in print order, and riso or screen print.
  // Riso inks are translucent, so riso needs every ink darker than the paper; otherwise it's a screen print with opaque inks.
  function analyse(c) {
    const ink = c.ink, paper = ink.bg.toLowerCase();
    const plates = [];
    for (const [k, role] of [['ink', 'type'], ['acc', 'accent'], ['on', 'type on accent']]) {
      const hex = ink[k].toLowerCase();
      if (hex === paper) continue;   // drawn in the paper colour: it's a knockout, not an ink
      let p = plates.find(p => p.hex === hex);
      if (!p) plates.push(p = { hex, roles: [], lab: lab(hex) });
      p.roles.push(role);
    }
    const paperLab = lab(paper);
    const riso = plates.length > 0 && plates.every(p => p.lab[0] < paperLab[0] - 4);
    plates.sort((a, b) => b.lab[0] - a.lab[0]);   // lightest first: the usual print order
    plates.forEach((p, i) => {
      p.key = KEYS[i];
      p.angle = ANGLES[i + (3 - plates.length)];
      if (riso) p.drum = nearestDrum(p.lab);
      p.proof = riso ? p.drum.hex : p.hex;
      p.rgb = hexRgb(p.proof);
      p.name = riso ? p.drum.name : p.hex.toUpperCase();
    });
    const blocker = riso ? null : plates.find(p => p.lab[0] >= paperLab[0] - 4);
    return { paper, paperRgb: hexRgb(paper), paperName: c.inkName, method: riso ? 'riso' : 'screen', blocker, plates, layout: c.layout };
  }

  // Draw the poster with key colours into ctx (w × h px), poster unit (ox, oy) at the top-left, `scale` px per unit
  function renderKeyed(ctx, item, idx, o, info, scale, ox, oy, w, h) {
    const key = { bg: '#000000' };
    const c0 = choose(item, idx, o);
    for (const k of ['ink', 'acc', 'on']) {
      const hex = c0.ink[k].toLowerCase();
      key[k] = hex === info.paper ? '#000000' : info.plates.find(p => p.hex === hex).key;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
    ctx.setTransform(scale, 0, 0, scale, -ox * scale, -oy * scale);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    const c = choose(item, idx, o);   // a fresh rng, so the layout draws exactly as on the wall
    const kc = { ...c, ink: key };
    frame(ctx, item, kc);
    draw[c.layout](ctx, item, kc);
  }

  // Separable square max filter: grows coverage by r px
  function dilate(src, w, h, r) {
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let m = 0; const a = Math.max(0, x - r), b = Math.min(w - 1, x + r);
        for (let i = a; i <= b; i++) if (src[row + i] > m) m = src[row + i];
        tmp[row + x] = m;
      }
    }
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) {
        let m = 0; const a = Math.max(0, y - r), b = Math.min(h - 1, y + r);
        for (let i = a; i <= b; i++) if (tmp[i * w + x] > m) m = tmp[i * w + x];
        out[y * w + x] = m;
      }
    }
    return out;
  }

  // Clustered-dot screen threshold (0..1) at a point in mm, for a plate's angle
  function screenAt(u, v, angle) {
    const cell = 25.4 / LPI, a = angle * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    const x = (u * ca + v * sa) / cell, y = (-u * sa + v * ca) / cell;
    const f = (Math.cos(2 * Math.PI * x) + Math.cos(2 * Math.PI * y)) / 2;
    return Math.min(.99, Math.max(.01, (1 - f) / 2));
  }

  // Separate a region of the poster into plate densities (Uint8, 0–255), trapped and screened.
  // film: true makes 1-bit plates for output; otherwise edges keep their anti-aliasing for the on-screen proof.
  function separate({ item, idx, o, info, scale, ox = 0, oy = 0, w, h, trapMm = 0, trimMm, film = false, canvas }) {
    const cv = canvas || document.createElement('canvas');
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    renderKeyed(ctx, item, idx, o, info, scale, ox, oy, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const n = info.plates.length, N = w * h;
    const cov = info.plates.map((_, p) => { const a = new Float32Array(N); for (let i = 0; i < N; i++) a[i] = data[i * 4 + p] / 255; return a; });
    const mmPerUnit = trimMm / W, pxPerMm = scale / mmPerUnit;
    // Trap: each lighter ink spreads under the darker inks that print after it, so drift shows ink, not paper
    const r = trapMm > 0 ? Math.max(1, Math.round(trapMm * pxPerMm)) : 0;
    if (r) for (let p = 0; p < n - 1; p++) {
      const grown = dilate(cov[p], w, h, r), a = cov[p];
      for (let i = 0; i < N; i++) {
        let darker = 0; for (let q = p + 1; q < n; q++) darker += cov[q][i];
        if (darker > 0 && grown[i] > a[i]) a[i] = Math.max(a[i], Math.min(grown[i], darker));
      }
    }
    // Density: solids stay solid; flat tints (a pixel matching its neighbours) get a halftone dot; edges keep their
    // anti-aliasing on screen, or snap at 50% on a film
    const D = cov.map((a, p) => {
      const d = new Uint8Array(N), ang = info.plates[p].angle;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x, c = a[i];
        if (c <= .02) continue;
        if (c >= .98) { d[i] = 255; continue; }
        const l = x ? a[i - 1] : c, rr = x < w - 1 ? a[i + 1] : c, u = y ? a[i - w] : c, dn = y < h - 1 ? a[i + w] : c;
        const tint = Math.abs(l - c) < .12 && Math.abs(rr - c) < .12 && Math.abs(u - c) < .12 && Math.abs(dn - c) < .12;
        if (tint) d[i] = c > screenAt((x / scale + ox) * mmPerUnit, (y / scale + oy) * mmPerUnit, ang) ? 255 : 0;
        else d[i] = film ? (c >= .5 ? 255 : 0) : Math.round(c * 255);
      }
      return d;
    });
    return { w, h, D, scale, ox, oy, pxPerMm };
  }

  // Cheap deterministic noise
  const hash2 = (x, y, s) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  function vnoise(x, y, s) {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }

  // Where each plate lands on the press: the first plate sets the register, the rest drift by up to regMm
  function drift(info, seed, regMm) {
    return info.plates.map((_, p) => {
      if (!p) return [0, 0];
      const a = hash2(seed, p, 7) * Math.PI * 2, m = regMm * (.55 + .45 * hash2(seed, p, 11));
      return [Math.cos(a) * m, Math.sin(a) * m];
    });
  }

  // Composite separated plates onto the paper as the press would. pad: px of the region kept as margin for drift
  function proof(sep, info, { regMm = 0, seed = 1, pad = 0 } = {}) {
    const { w, h, D, scale, ox, oy, pxPerMm } = sep, ow = w - 2 * pad, oh = h - 2 * pad;
    const img = new ImageData(ow, oh), out = img.data;
    const riso = info.method === 'riso', [pr, pg, pb] = info.paperRgb;
    const shifts = drift(info, seed, regMm).map(([dx, dy]) => [Math.round(dx * pxPerMm), Math.round(dy * pxPerMm)]);
    const n = info.plates.length, inks = info.plates.map(p => p.rgb);
    // Grain and mottle live in poster units, so the loupe shows the same sheet magnified
    const ax = Math.round(ox * scale), ay = Math.round(oy * scale);
    for (let y = 0; y < oh; y++) {
      const sy = y + pad, uy = sy / scale + oy;
      for (let x = 0; x < ow; x++) {
        const sx = x + pad, ux = sx / scale + ox;
        const g = 1 + (hash2(sx + ax, sy + ay, 3) - .5) * .045 + (vnoise(ux / 18, uy / 18, 5) - .5) * .03;
        let r = pr * g, gg = pg * g, b = pb * g;
        for (let p = 0; p < n; p++) {
          const tx = sx - shifts[p][0], ty = sy - shifts[p][1];
          if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
          let d = D[p][ty * w + tx];
          if (!d) continue;
          d /= 255;
          // Riso ink lies uneven and speckles; screen ink lies flat and opaque
          d *= riso ? .84 + .16 * vnoise(ux / 7 + p * 19, uy / 7, 9) - (hash2(sx + ax, sy + ay, p + 20) < .025 ? .3 : 0)
                    : .97 + .03 * vnoise(ux / 10 + p * 19, uy / 10, 9);
          if (d <= 0) continue;
          const [ir, ig, ib] = inks[p];
          if (riso) { r *= 1 - d * (1 - ir / 255); gg *= 1 - d * (1 - ig / 255); b *= 1 - d * (1 - ib / 255); }
          else { r += (ir - r) * d; gg += (ig - gg) * d; b += (ib - b) * d; }
        }
        const i = (y * ow + x) * 4;
        out[i] = r; out[i + 1] = gg; out[i + 2] = b; out[i + 3] = 255;
      }
    }
    return img;
  }

  // Share of the sheet each plate inks, from a full-poster separation
  const coverage = sep => sep.D.map(d => { let s = 0; for (let i = 0; i < d.length; i++) s += d[i]; return s / 255 / d.length; });

  // One plate as a canvas: ink (rgb) where the plate prints, clear elsewhere
  function plateCanvas(sep, p, rgb) {
    const { w, h, D } = sep, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d'), img = ctx.createImageData(w, h), out = img.data, d = D[p];
    for (let i = 0; i < d.length; i++) { const j = i * 4; out[j] = rgb[0]; out[j + 1] = rgb[1]; out[j + 2] = rgb[2]; out[j + 3] = d[i]; }
    ctx.putImageData(img, 0, 0);
    return cv;
  }

  // A 1-bit film: black where the plate prints, white elsewhere, as a PNG blob
  function filmBlob(sep, p) {
    const { w, h, D } = sep, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d'), img = ctx.createImageData(w, h), out = img.data, d = D[p];
    for (let i = 0; i < d.length; i++) { const v = d[i] ? 0 : 255, j = i * 4; out[j] = out[j + 1] = out[j + 2] = v; out[j + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    return new Promise(res => cv.toBlob(res, 'image/png'));
  }

  return { analyse, separate, proof, coverage, plateCanvas, filmBlob, drift, trimOf, SIZES, LPI };
})();

/* Deterministic visual fingerprints for Painted Twin. Shared by the browser and verification script. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.VisualDNA = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const WEIGHTS = Object.freeze({
    composition: .35,
    tonal: .20,
    palette: .25,
    framing: .20,
  });

  /* Raw signals are bounded 0–1 but rarely low: two unrelated paintings average 64% raw. For display, every
     signal and the weighted score are rescaled so the collection's average unrelated pair reads 0% and an
     identical image reads 100%. The anchors are the means over all pairs of the indexed paintings (best of
     straight and mirrored); tools/verify_visual_dna.mjs recomputes them and fails when the index drifts.
     Because means are linear, the score anchor equals the weighted sum of the signal anchors. Ranking uses
     the raw score, so the rescaling never changes which paintings match. */
  const TYPICAL = Object.freeze({
    score: .639,
    composition: .3274,
    tonal: .7648,
    palette: .8389,
    framing: .8086,
  });

  const clamp01 = value => Math.max(0, Math.min(1, value));

  function asBytes(value, length, name) {
    if (!value || value.length !== length) throw new Error(`${name} must contain ${length} values`);
    return value instanceof Uint8Array ? value.slice() : Uint8Array.from(value);
  }

  function zscore(values) {
    let mean = 0;
    for (const value of values) mean += value;
    mean /= values.length;
    let spread = 0;
    for (const value of values) spread += (value - mean) ** 2;
    spread = Math.sqrt(spread / values.length) || 1;
    return Float32Array.from(values, value => (value - mean) / spread);
  }

  function flipGrid(values, size) {
    const Type = values instanceof Uint8Array ? Uint8Array
      : values instanceof Float32Array ? Float32Array
      : Array;
    const out = new Type(values.length);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) out[y * size + x] = values[y * size + size - 1 - x];
    }
    return out;
  }

  function toneMass(luminance) {
    const mass = new Uint8Array(16);
    for (let cy = 0; cy < 4; cy++) {
      for (let cx = 0; cx < 4; cx++) {
        let sum = 0;
        for (let y = 0; y < 4; y++) {
          for (let x = 0; x < 4; x++) sum += luminance[(cy * 4 + y) * 16 + cx * 4 + x];
        }
        mass[cy * 4 + cx] = Math.round(sum / 16);
      }
    }
    return mass;
  }

  function lab([r, g, b]) {
    const linear = value => {
      value /= 255;
      return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
    };
    const R = linear(r), G = linear(g), B = linear(b);
    const X = (R * .4124 + G * .3576 + B * .1805) / .95047;
    const Y = R * .2126 + G * .7152 + B * .0722;
    const Z = (R * .0193 + G * .1192 + B * .9505) / 1.08883;
    const pivot = value => value > .008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116;
    return [116 * pivot(Y) - 16, 500 * (pivot(X) - pivot(Y)), 200 * (pivot(Y) - pivot(Z))];
  }

  function rgbFromHex(hex) {
    const match = /^#([0-9a-f]{6})$/i.exec(String(hex));
    if (!match) return null;
    const value = Number.parseInt(match[1], 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  }

  function rgbToHex([r, g, b]) {
    return `#${[r, g, b].map(value => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')).join('')}`;
  }

  function normalisePalette(input, fallbackCells) {
    let palette = [];
    if (Array.isArray(input)) {
      palette = input.flatMap(entry => {
        const hex = Array.isArray(entry) ? entry[0] : entry.hex;
        const rgb = Array.isArray(entry) ? rgbFromHex(hex) : entry.rgb || rgbFromHex(hex);
        const share = Number(Array.isArray(entry) ? entry[1] : entry.share);
        return rgb && Number.isFinite(share) && share > 0 ? [{ rgb, hex: hex || rgbToHex(rgb), share }] : [];
      });
    }
    if (!palette.length && fallbackCells?.length === 48) {
      palette = Array.from({ length: 16 }, (_, index) => {
        const rgb = [fallbackCells[index * 3], fallbackCells[index * 3 + 1], fallbackCells[index * 3 + 2]];
        return { rgb, hex: rgbToHex(rgb), share: 1 / 16 };
      });
    }
    if (!palette.length) palette = [{ rgb: [255, 255, 255], hex: '#ffffff', share: 1 }];
    const total = palette.reduce((sum, entry) => sum + entry.share, 0);
    return palette.map(entry => ({
      rgb: entry.rgb.slice(),
      hex: rgbToHex(entry.rgb),
      share: entry.share / total,
      lab: lab(entry.rgb),
    })).sort((a, b) => b.share - a.share);
  }

  function orientation(ar) {
    if (ar < .92) return 'portrait';
    if (ar > 1.08) return 'landscape';
    return 'square';
  }

  function formatRatio(ar) {
    const common = [
      [1, 1], [5, 4], [4, 3], [3, 2], [16, 10], [16, 9], [2, 1], [5, 2], [3, 1],
    ];
    const inverse = ar < 1;
    const ratio = inverse ? 1 / ar : ar;
    const nearest = common.map(([a, b]) => ({ label: inverse ? `${b}:${a}` : `${a}:${b}`, value: a / b }))
      .find(candidate => Math.abs(Math.log(ratio / candidate.value)) < .035);
    if (nearest) return nearest.label;
    return inverse ? `1:${(1 / ar).toFixed(2)}` : `${ar.toFixed(2)}:1`;
  }

  function prepare(input) {
    const luminance = asBytes(input.Lr, 256, 'Luminance fingerprint');
    const cells = input.Cr ? asBytes(input.Cr, 48, 'Colour cells') : null;
    const ar = Number(input.ar);
    if (!Number.isFinite(ar) || ar <= 0) throw new Error('Aspect ratio must be positive');
    const Lz = zscore(luminance);
    const mass = toneMass(luminance);
    return {
      Lr: luminance,
      LrF: flipGrid(luminance, 16),
      Lz,
      LzF: flipGrid(Lz, 16),
      mass,
      massF: flipGrid(mass, 4),
      palette: normalisePalette(input.pal || input.palette, cells),
      ar,
      orientation: orientation(ar),
      flat: luminance.every(value => value === luminance[0]),
    };
  }

  function reflect(fp) {
    return {
      Lr: fp.LrF.slice(),
      LrF: fp.Lr.slice(),
      Lz: fp.LzF.slice(),
      LzF: fp.Lz.slice(),
      mass: fp.massF.slice(),
      massF: fp.mass.slice(),
      palette: fp.palette,
      ar: fp.ar,
      orientation: fp.orientation,
      flat: fp.flat,
    };
  }

  function compositionSimilarity(a, b) {
    let squared = 0;
    for (let i = 0; i < a.length; i++) squared += (a[i] - b[i]) ** 2;
    return clamp01(1 - Math.sqrt(squared / a.length) / 2);
  }

  function tonalSimilarity(a, b) {
    let difference = 0;
    for (let i = 0; i < a.length; i++) difference += Math.abs(a[i] - b[i]);
    return clamp01(1 - difference / (a.length * 255));
  }

  function labDistance(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  }

  function paletteSimilarity(a, b) {
    const direction = (from, to) => {
      let total = 0;
      for (const colour of from) {
        let nearest = Infinity;
        for (const candidate of to) nearest = Math.min(nearest, labDistance(colour.lab, candidate.lab));
        total += colour.share * nearest;
      }
      return total;
    };
    const distance = (direction(a, b) + direction(b, a)) / 2;
    return clamp01(1 - distance / 100);
  }

  function ratioSimilarity(a, b) {
    return clamp01(1 - Math.abs(Math.log(a / b)) / Math.log(4));
  }

  function orientationSimilarity(a, b) {
    if (a === b) return 1;
    return a === 'square' || b === 'square' ? .5 : 0;
  }

  /* Framing: three quarters aspect ratio, one quarter the portrait/landscape/square class. */
  function framingSimilarity(a, b) {
    return .75 * ratioSimilarity(a.ar, b.ar) + .25 * orientationSimilarity(a.orientation, b.orientation);
  }

  function compare(a, b, flipped = false) {
    const scores = {
      // A featureless image has no arrangement to match; its all-zero map would otherwise score 50% against anything.
      composition: a.flat || b.flat ? 0 : compositionSimilarity(a.Lz, flipped ? b.LzF : b.Lz),
      tonal: tonalSimilarity(a.mass, flipped ? b.massF : b.mass),
      palette: paletteSimilarity(a.palette, b.palette),
      framing: framingSimilarity(a, b),
    };
    const score = Object.entries(WEIGHTS).reduce((sum, [key, weight]) => sum + scores[key] * weight, 0);
    return { score, scores };
  }

  const rescale = (value, typical) => clamp01((value - typical) / (1 - typical));

  /* Display values for a compare() result, against the collection's average unrelated pair. */
  function calibrate(result) {
    const scores = {};
    for (const key of Object.keys(WEIGHTS)) scores[key] = rescale(result.scores[key], TYPICAL[key]);
    return { score: rescale(result.score, TYPICAL.score), scores };
  }

  function composite(data, offset) {
    const alpha = data[offset + 3] / 255;
    return [
      data[offset] * alpha + 255 * (1 - alpha),
      data[offset + 1] * alpha + 255 * (1 - alpha),
      data[offset + 2] * alpha + 255 * (1 - alpha),
    ];
  }

  function dominantPalette(data) {
    const bins = new Map();
    for (let y = 0; y < 128; y += 4) {
      for (let x = 0; x < 128; x += 4) {
        const rgb = composite(data, (y * 128 + x) * 4);
        const key = ((rgb[0] >> 4) << 8) | ((rgb[1] >> 4) << 4) | (rgb[2] >> 4);
        const bin = bins.get(key) || [0, 0, 0, 0, key];
        bin[0] += rgb[0]; bin[1] += rgb[1]; bin[2] += rgb[2]; bin[3]++;
        bins.set(key, bin);
      }
    }
    const points = [...bins.values()].map(([r, g, b, count, key]) => ({
      rgb: [r / count, g / count, b / count],
      count,
      key,
    }));
    const total = points.reduce((sum, point) => sum + point.count, 0);
    const boxes = [points];
    while (boxes.length < 6) {
      let selected = -1, selectedAxis = 0, selectedPriority = -1;
      boxes.forEach((box, index) => {
        if (box.length < 2) return;
        const ranges = [0, 1, 2].map(channel => {
          const values = box.map(point => point.rgb[channel]);
          return Math.max(...values) - Math.min(...values);
        });
        const axis = ranges.indexOf(Math.max(...ranges));
        const weight = box.reduce((sum, point) => sum + point.count, 0);
        const priority = ranges[axis] * weight;
        if (priority > selectedPriority) {
          selected = index; selectedAxis = axis; selectedPriority = priority;
        }
      });
      if (selected < 0) break;
      const box = boxes[selected].slice().sort((a, b) =>
        a.rgb[selectedAxis] - b.rgb[selectedAxis] || a.key - b.key);
      const half = box.reduce((sum, point) => sum + point.count, 0) / 2;
      let seen = 0, split = 1;
      for (let i = 0; i < box.length - 1; i++) {
        seen += box[i].count;
        if (seen >= half) { split = i + 1; break; }
      }
      boxes.splice(selected, 1, box.slice(0, split), box.slice(split));
    }
    return boxes.map(box => {
      const weight = box.reduce((sum, point) => sum + point.count, 0);
      const rgb = [0, 1, 2].map(channel =>
        box.reduce((sum, point) => sum + point.rgb[channel] * point.count, 0) / weight);
      return [rgbToHex(rgb), weight / total];
    }).sort((a, b) => b[1] - a[1]);
  }

  function fingerprintFromPixels(data, width, height) {
    if (!data || data.length !== 128 * 128 * 4) throw new Error('Expected a 128×128 RGBA sample');
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      throw new Error('Image dimensions must be positive');
    }
    const luminance = new Uint8Array(256);
    const cells = new Uint8Array(48);
    for (let cy = 0; cy < 16; cy++) {
      for (let cx = 0; cx < 16; cx++) {
        let sum = 0;
        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            const rgb = composite(data, ((cy * 8 + y) * 128 + cx * 8 + x) * 4);
            sum += (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000;
          }
        }
        luminance[cy * 16 + cx] = Math.round(sum / 64);
      }
    }
    for (let cy = 0; cy < 4; cy++) {
      for (let cx = 0; cx < 4; cx++) {
        const totals = [0, 0, 0];
        for (let y = 0; y < 32; y++) {
          for (let x = 0; x < 32; x++) {
            const rgb = composite(data, ((cy * 32 + y) * 128 + cx * 32 + x) * 4);
            for (let channel = 0; channel < 3; channel++) totals[channel] += rgb[channel];
          }
        }
        const index = (cy * 4 + cx) * 3;
        for (let channel = 0; channel < 3; channel++) cells[index + channel] = Math.round(totals[channel] / 1024);
      }
    }
    return prepare({ Lr: luminance, Cr: cells, pal: dominantPalette(data), ar: width / height });
  }

  return {
    TYPICAL,
    WEIGHTS,
    calibrate,
    compare,
    fingerprintFromPixels,
    formatRatio,
    lab,
    orientation,
    prepare,
    reflect,
  };
});

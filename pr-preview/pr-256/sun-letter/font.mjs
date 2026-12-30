// A single-line alphabet for lettering made of dots: capitals 6 units high, baseline at y = 6, y down.
// Each glyph is its width and an SVG-style path of M, L and Q commands. Accents are drawn apart, so any mix of them works.
const G = {
  A: [4, 'M0 6L2 0L4 6M.67 4L3.33 4'], B: [4, 'M0 6L0 0L2.2 0Q3.7 0 3.7 1.45Q3.7 2.9 2.2 2.9L0 2.9M2.2 2.9Q4 2.9 4 4.45Q4 6 2.2 6L0 6'],
  C: [4, 'M4 1.2Q3.4 0 2.1 0Q0 0 0 3Q0 6 2.1 6Q3.4 6 4 4.8'], D: [4, 'M0 6L0 0L1.6 0Q4 0 4 3Q4 6 1.6 6L0 6'],
  E: [3.6, 'M3.6 0L0 0L0 6L3.6 6M0 3L3 3'], F: [3.6, 'M3.6 0L0 0L0 6M0 3L3 3'],
  G: [4, 'M4 1.2Q3.4 0 2.1 0Q0 0 0 3Q0 6 2.1 6Q4 6 4 4L4 3.3L2.4 3.3'], H: [4, 'M0 0L0 6M4 0L4 6M0 3L4 3'],
  I: [0, 'M0 0L0 6'], J: [3, 'M3 0L3 4.4Q3 6 1.5 6Q0 6 0 4.6'], K: [4, 'M0 0L0 6M3.8 0L0 3.7M1.3 2.5L4 6'], L: [3.4, 'M0 0L0 6L3.4 6'],
  M: [4.8, 'M0 6L0 0L2.4 3.8L4.8 0L4.8 6'], N: [4, 'M0 6L0 0L4 6L4 0'], O: [4.4, 'M2.2 0Q4.4 0 4.4 3Q4.4 6 2.2 6Q0 6 0 3Q0 0 2.2 0'],
  P: [4, 'M0 6L0 0L2.3 0Q4 0 4 1.65Q4 3.3 2.3 3.3L0 3.3'], Q: [4.4, 'M2.2 0Q4.4 0 4.4 3Q4.4 6 2.2 6Q0 6 0 3Q0 0 2.2 0M2.9 4.4L4.6 6.5'],
  R: [4, 'M0 6L0 0L2.3 0Q4 0 4 1.65Q4 3.3 2.3 3.3L0 3.3M2 3.3L4 6'], S: [4, 'M3.8 1.1Q3.3 0 1.95 0Q.2 0 .2 1.5Q.2 2.7 2 3Q4 3.3 4 4.5Q4 6 2 6Q.5 6 0 4.8'],
  T: [4, 'M0 0L4 0M2 0L2 6'], U: [4, 'M0 0L0 4Q0 6 2 6Q4 6 4 4L4 0'], V: [4, 'M0 0L2 6L4 0'], W: [5.6, 'M0 0L1.4 6L2.8 1.4L4.2 6L5.6 0'],
  X: [4, 'M0 0L4 6M4 0L0 6'], Y: [4, 'M0 0L2 3L4 0M2 3L2 6'], Z: [4, 'M0 0L4 0L0 6L4 6'],
  0: [3.8, 'M1.9 0Q3.8 0 3.8 3Q3.8 6 1.9 6Q0 6 0 3Q0 0 1.9 0'], 1: [1.5, 'M0 1.2L1.5 0L1.5 6'], 2: [3.8, 'M0 1.5Q.2 0 1.9 0Q3.7 0 3.7 1.6Q3.7 2.8 2.4 3.9L0 6L3.8 6'],
  3: [3.8, 'M.1 0L3.6 0L1.7 2.4Q3.8 2.4 3.8 4.2Q3.8 6 1.8 6Q.5 6 0 4.9'], 4: [4, 'M3 6L3 0L0 4.2L4 4.2'], 5: [3.8, 'M3.5 0L.5 0L.2 2.7Q1 2.2 1.9 2.2Q3.8 2.2 3.8 4.1Q3.8 6 1.8 6Q.5 6 0 5'],
  6: [3.8, 'M3.3 .5Q2.8 0 2.1 0Q0 0 0 4Q0 6 1.9 6Q3.8 6 3.8 4.2Q3.8 2.5 1.9 2.5Q.4 2.5 0 4'], 7: [3.8, 'M0 0L3.8 0L1.3 6'],
  8: [3.8, 'M1.9 2.8Q.3 2.8 .3 1.4Q.3 0 1.9 0Q3.5 0 3.5 1.4Q3.5 2.8 1.9 2.8Q0 2.8 0 4.4Q0 6 1.9 6Q3.8 6 3.8 4.4Q3.8 2.8 1.9 2.8'],
  9: [3.8, 'M.5 5.5Q1 6 1.7 6Q3.8 6 3.8 2Q3.8 0 1.9 0Q0 0 0 1.8Q0 3.5 1.9 3.5Q3.4 3.5 3.8 2'],
  '.': [0, 'M0 6L0 6'], ',': [.6, 'M.6 5.8L0 7.2'], '!': [0, 'M0 0L0 4M0 6L0 6'], '?': [3.6, 'M0 1.4Q.2 0 1.8 0Q3.6 0 3.6 1.5Q3.6 2.4 2.6 3Q1.8 3.5 1.8 4.2M1.8 6L1.8 6'],
  "'": [0, 'M0 0L0 1.2'], '"': [1.2, 'M0 0L0 1.2M1.2 0L1.2 1.2'], '-': [2.4, 'M0 3.2L2.4 3.2'], '+': [3, 'M0 3.2L3 3.2M1.5 1.7L1.5 4.7'], '=': [3, 'M0 2.4L3 2.4M0 4L3 4'],
  ':': [0, 'M0 2L0 2M0 5L0 5'], ';': [.6, 'M.6 2L.6 2M.6 5L0 6.6'], '/': [3, 'M0 6L3 0'], '(': [1.4, 'M1.4 -.4Q0 1.2 0 3Q0 4.8 1.4 6.4'], ')': [1.4, 'M0 -.4Q1.4 1.2 1.4 3Q1.4 4.8 0 6.4'],
  '&': [4.6, 'M4.6 6L1.2 1.9Q.5 0 1.9 0Q3.3 0 2.8 1.7Q2.4 2.6 1 3.3Q0 3.8 0 4.6Q0 6 1.7 6Q3.6 6 4.4 3.4'], '*': [2.6, 'M1.3 0L1.3 3M0 .75L2.6 2.25M2.6 .75L0 2.25'], '#': [4, 'M1.4 .5L.8 5.5M3.2 .5L2.6 5.5M.2 2.1L4 2.1M0 3.9L3.8 3.9'],
  '♥': [5, 'M2.5 6L.4 3.4Q-.4 2 .3 1Q1.5 -.4 2.5 1.7Q3.5 -.4 4.7 1Q5.4 2 4.6 3.4L2.5 6'], '☀': [5, 'M2.5 1.6Q3.9 1.6 3.9 3Q3.9 4.4 2.5 4.4Q1.1 4.4 1.1 3Q1.1 1.6 2.5 1.6M2.5 0L2.5 .6M2.5 5.4L2.5 6M-.2 3L.2 3M4.8 3L5.2 3M.5 1L.9 1.4M4.1 4.6L4.5 5M4.5 1L4.1 1.4M.9 4.6L.5 5'],
  Ł: [3.8, 'M.5 0L.5 6L3.8 6M-.4 3.7L2 2.3'], Ø: [4.4, 'M2.2 0Q4.4 0 4.4 3Q4.4 6 2.2 6Q0 6 0 3Q0 0 2.2 0M.4 6.4L4 -.4'], Đ: [4, 'M0 6L0 0L1.6 0Q4 0 4 3Q4 6 1.6 6L0 6M-.7 3L1.4 3'],
  Æ: [5.6, 'M0 6L2.4 0L5.6 0M1 3.8L2.6 3.8M2.6 0L2.6 6L5.6 6M2.6 3L5 3'], Œ: [5.8, 'M2.6 0Q0 0 0 3Q0 6 2.6 6L5.8 6M2.6 0L5.8 0M2.6 0L2.6 6M2.6 3L5.2 3'],
};
// Combining accents, centred on x = 0; those above sit over y = 0
const ACCENT = {
  '\u0300': 'M-.7 -2.1L.4 -1.2', '\u0301': 'M.7 -2.1L-.4 -1.2', '\u0302': 'M-1 -1.1L0 -2.1L1 -1.1', '\u0303': 'M-1.3 -1.2Q-.7 -2.3 0 -1.6Q.7 -.9 1.3 -2', '\u0304': 'M-1.1 -1.5L1.1 -1.5',
  '\u0306': 'M-1.1 -2.1Q0 -.5 1.1 -2.1', '\u0307': 'M0 -1.5L0 -1.5', '\u0308': 'M-.9 -1.5L-.9 -1.5M.9 -1.5L.9 -1.5', '\u030a': 'M0 -.9Q-.8 -.9 -.8 -1.6Q-.8 -2.3 0 -2.3Q.8 -2.3 .8 -1.6Q.8 -.9 0 -.9',
  '\u030b': 'M-.2 -2.1L-.9 -1.2M1.2 -2.1L.5 -1.2', '\u030c': 'M-1 -2.1L0 -1.1L1 -2.1', '\u0327': 'M0 6L0 6.8Q1 6.9 .4 7.7', '\u0328': 'M1.7 6Q.6 7.2 1.9 7.6',
};
const SAME = { '’': "'", '‘': "'", '“': '"', '”': '"', '„': '"', '–': '-', '—': '-', '…': '...', '❤': '♥', '\ufe0f': '', ẞ: 'SS', Ð: 'Đ', '×': 'X' };
const GAP = 1.7, SPACE = 2.4, LINE = 8.6, ABOVE = 1.6;

function strokes(d) { // path to polylines
  const out = []; let at = [0, 0];
  for (const [, cmd, rest] of d.matchAll(/([MLQ])([^MLQ]*)/g)) {
    const n = rest.match(/-?\d*\.?\d+/g).map(Number);
    if (cmd === 'M') out.push([at = n]);
    else if (cmd === 'L') out.at(-1).push(at = n);
    else { const [a, b, x, y] = n, p = at; for (let k = 1; k <= 10; k++) { const t = k / 10, u = 1 - t; out.at(-1).push([u * u * p[0] + 2 * u * t * a + t * t * x, u * u * p[1] + 2 * u * t * b + t * t * y]); } at = [x, y]; }
  }
  return out;
}

// One line of text: { width, strokes, high (has an accent above), missing: characters with no drawing }
export function line(text) {
  const s = [...text.toUpperCase()].map(c => SAME[c] ?? c).join('').normalize('NFD'), out = [], missing = [];
  let x = 0, pen = 0, last = null, high = false;
  for (const c of s) {
    if (ACCENT[c]) {
      if (!last) continue;
      const [x0, w] = last, dx = x0 + (c === '\u0328' ? w - 1.9 : w / 2);
      for (const p of strokes(ACCENT[c])) out.push(p.map(([a, b]) => [a + dx, b]));
      if (c !== '\u0327' && c !== '\u0328') high = true;
      continue;
    }
    if (/\s/.test(c)) { x += SPACE; last = null; continue; }
    if (!G[c]) { missing.push(c); last = null; continue; }
    const [w, d] = G[c];
    for (const p of strokes(d)) out.push(p.map(([a, b]) => [a + x, b]));
    last = [x, w]; pen = x + w; x += w + GAP;
  }
  return { width: Math.max(pen, .01), strokes: out, high, missing };
}

// Text set as large as the box allows, broken where that helps; typed line breaks are kept.
// Returns { strokes, scale (mm per unit), missing } with y down and the origin at the box's centre
export function setText(text, W, H) {
  const paragraphs = text.split('\n').map(p => p.trim().split(/\s+/).filter(Boolean)).filter(p => p.length);
  if (!paragraphs.length) return { strokes: [], scale: 0, missing: [] };
  const wrap = limit => paragraphs.flatMap(words => {
    const rows = [[]];
    for (const w of words) { const row = rows.at(-1); if (row.length && line([...row, w].join(' ')).width > limit) rows.push([w]); else row.push(w); }
    return rows.map(r => r.join(' '));
  });
  const widths = new Set(paragraphs.flatMap(words => words.flatMap((_, i) => words.slice(i).map((_, k) => line(words.slice(i, i + k + 1).join(' ')).width))));
  let best = null;
  for (const limit of widths) {
    const rows = wrap(limit + .001).map(line), tops = []; let y = 0;
    for (const r of rows) { if (r.high) y += ABOVE; tops.push(y); y += LINE; }
    const height = y - LINE + 6, up = rows[0].high ? ABOVE : 0, width = Math.max(...rows.map(r => r.width)), scale = Math.min(W / width, H / height, 11);
    if (!best || scale > best.scale + 1e-9) best = { rows, tops, height, scale, up };
  }
  const { rows, tops, height, scale } = best, out = [];
  rows.forEach((r, k) => { for (const p of r.strokes) out.push(p.map(([x, y]) => [(x - r.width / 2) * scale, (y + tops[k] - height / 2) * scale])); });
  return { strokes: out, scale, missing: [...new Set(rows.flatMap(r => r.missing))] };
}

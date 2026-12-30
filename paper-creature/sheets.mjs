// The printed sheets: the drawing laid onto every flat face, with cut lines, fold lines, tabs and numbers. All in millimetres.
import { HEAD, MARGIN, onSheet, PAPERS } from './net.mjs';

const f = v => +v.toFixed(2), lerp = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);

// art: the coloured picture as a canvas; ratio: its pixels per picture pixel of the outline
export function painter(body, art, ratio) {
  const s = Math.min(1, 500 / Math.max(art.width, art.height)), small = document.createElement('canvas'); small.width = Math.round(art.width * s); small.height = Math.round(art.height * s);
  const g = small.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(art, 0, 0, small.width, small.height); const { data } = g.getImageData(0, 0, small.width, small.height), W = small.width, H = small.height;
  const colour = ([u, v]) => { const x = u * ratio * s | 0, y = v * ratio * s | 0; let r = 0, G = 0, b = 0, n = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const X = Math.max(0, Math.min(W - 1, x + i)), Y = Math.max(0, Math.min(H - 1, y + j)), q = (Y * W + X) * 4; r += data[q]; G += data[q + 1]; b += data[q + 2]; n++; } return `rgb(${r / n | 0} ${G / n | 0} ${b / n | 0})`; };
  const path = (c, p) => { c.beginPath(); p.forEach((v, i) => c[i ? 'lineTo' : 'moveTo'](v[0], v[1])); c.closePath(); };
  // One flat face on the sheet, grown by `bleed` mm so no white shows along a cut
  const face = (c, face, to, bleed) => {
    const F = body.F[face.i], q = face.pts.map(to), m = q.reduce((a, p) => [a[0] + p[0] / q.length, a[1] + p[1] / q.length], [0, 0]); c.save();
    path(c, bleed ? q.map(p => { const l = Math.hypot(p[0] - m[0], p[1] - m[1]) || 1; return [p[0] + (p[0] - m[0]) / l * bleed * 1.6, p[1] + (p[1] - m[1]) / l * bleed * 1.6]; }) : q);
    if (F.part === 'band') { // the colour just inside the outline, pulled straight across
      const i = F.rim, a = body.inset[i], b = body.inset[(i + 1) % body.R], A = lerp(q[0], q[1], 0.5), B = lerp(q[3], q[2], 0.5), grad = c.createLinearGradient(A[0], A[1], B[0], B[1]); for (let t = 0; t <= 6; t++) grad.addColorStop(t / 6, colour(lerp(a, b, t / 6))); c.fillStyle = grad; c.fill();
    } else {
      const [p0, p1, p2] = F.v.map(v => body.uv[v].map(x => x * ratio)), det = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (p1[1] - p0[1]), solve = k => { const d1 = q[1][k] - q[0][k], d2 = q[2][k] - q[0][k], a = (d1 * (p2[1] - p0[1]) - d2 * (p1[1] - p0[1])) / det, b = (d2 * (p1[0] - p0[0]) - d1 * (p2[0] - p0[0])) / det; return [a, b, q[0][k] - a * p0[0] - b * p0[1]]; };
      const [a, cc, e] = solve(0), [b, d, ff] = solve(1), xs = [p0[0], p1[0], p2[0]], ys = [p0[1], p1[1], p2[1]], pad = 16 * ratio, x0 = Math.max(0, Math.min(...xs) - pad), y0 = Math.max(0, Math.min(...ys) - pad), x1 = Math.min(art.width, Math.max(...xs) + pad), y1 = Math.min(art.height, Math.max(...ys) + pad);
      c.fillStyle = '#fff'; c.fill(); c.clip(); c.transform(a, b, cc, d, e, ff); c.imageSmoothingQuality = 'high'; c.drawImage(art, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
    }
    c.restore();
  };
  return (c, plan, sheet, k) => { // k: pixels per mm; draws the colours only
    const { h } = PAPERS[plan.paper]; c.setTransform(k, 0, 0, k, 0, 0);
    for (const bleed of [0.5, 0]) for (const p of plan.pieces) if (p.sheet === sheet) { const at = onSheet(p.place), to = v => { const [x, y] = at(v); return [x, h - y]; }; for (const q of p.faces) face(c, q, to, bleed); }
  };
}

export const FLAT = 0.05; // radians: a bend smaller than this needs no fold line
export function lines(plan, body, sheet) { // SVG path data for everything ruled on a sheet
  const { h } = PAPERS[plan.paper], out = { cut: '', away: '', toward: '', tabs: [], words: [], tie: null }, seg = (a, b) => `M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`;
  for (const p of plan.pieces) if (p.sheet === sheet) {
    const at = onSheet(p.place), to = v => { const [x, y] = at(v); return [x, h - y]; };
    for (const q of p.faces) if (q.parent >= 0 && Math.abs(q.bend) > FLAT) out[q.bend > 0 ? 'away' : 'toward'] += seg(to(q.hinge[0]), to(q.hinge[1]));
    for (const t of p.tabs) {
      const q = t.pts.map(to); out.tabs.push(`M${q.map(v => `${f(v[0])} ${f(v[1])}`).join('L')}Z`); out.cut += `M${q.map(v => `${f(v[0])} ${f(v[1])}`).join('L')}`; out[t.bend > -FLAT ? 'away' : 'toward'] += seg(q[0], q[3]);
      const m = q.reduce((a, v) => [a[0] + v[0] / 4, a[1] + v[1] / 4], [0, 0]), deep = Math.abs((q[3][0] - q[0][0]) * (q[1][1] - q[0][1]) - (q[3][1] - q[0][1]) * (q[1][0] - q[0][0])) / Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]);
      let a = Math.atan2(q[3][1] - q[0][1], q[3][0] - q[0][0]) * 180 / Math.PI; if (a > 90 || a <= -90) a += 180; if (t.label && deep > 2.6) out.words.push({ x: m[0], y: m[1], a, s: Math.min(3.2, deep * 0.55), t: t.label });
    }
    for (const m of p.marks) {
      const a = to(m.a), b = to(m.b), l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; out.cut += seg(a, b);
      if (m.label && l > 5) { let r = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI; if (r > 90 || r <= -90) r += 180; out.words.push({ x: (a[0] + b[0]) / 2 + n[0] * 1.9, y: (a[1] + b[1]) / 2 + n[1] * 1.9, a: r, s: 2.2, t: m.label, out: true, bare: m.bare }); }
    }
    if (!body.stand.ok && p.part === 'band') for (const q of p.faces) if (body.F[q.i].rim === body.stand.tieEdge) { const v = q.pts.map(to), A = body.V[body.F[q.i].v[0]][0], B = body.V[body.F[q.i].v[3]][0]; out.tie = lerp(lerp(v[0], v[1], 0.5), lerp(v[3], v[2], 0.5), A === B ? 0.5 : (body.stand.tie[0] - A) / (B - A)); }
  }
  return out;
}

const RULE = { cut: ['#111', 0.25], away: ['#111', 0.2, [2, 1.2]], toward: ['#c2210b', 0.25, [3, 0.8, 0.6, 0.8]] };
export function ruleCanvas(c, L, k) { // the same lines on a canvas, for the table
  c.setTransform(k, 0, 0, k, 0, 0); c.fillStyle = '#fff'; for (const t of L.tabs) c.fill(new Path2D(t));
  for (const [n, [col, w, dash = []]] of Object.entries(RULE)) { c.strokeStyle = col; c.globalAlpha = n === 'cut' ? 1 : 0.55; c.lineWidth = Math.max(w, 0.9 / k); c.setLineDash(dash); c.stroke(new Path2D(L[n])); } c.setLineDash([]); c.globalAlpha = 1;
}
export function sheetSvg(plan, body, sheet, image, { name = 'Paper Creature' } = {}) {
  const { w, h } = PAPERS[plan.paper], L = lines(plan, body, sheet), H = h - 0.5; // Safari spills a box as tall as the page onto a second one
  const word = o => `<text transform="translate(${f(o.x)} ${f(o.y)}) rotate(${f(o.a)})" y="${f(o.s * 0.35)}" font-size="${f(o.s)}" text-anchor="middle" fill="${o.bare ? '#c2210b' : o.out ? '#777' : '#111'}">${o.t}</text>`, y = MARGIN + 3;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${H}" width="${w}mm" height="${H}mm" font-family="'Space Mono', monospace" font-size="2.6" fill="#111"><title>Sheet ${sheet + 1} of ${plan.sheets}</title>
<image href="${image}" width="${w}" height="${h}" preserveAspectRatio="none"/>
<path d="${L.tabs.join('')}" fill="#fff"/><g fill="none" stroke-linecap="round" stroke-linejoin="round">${Object.entries(RULE).map(([n, [c, s, d]]) => `<path class="${n}" d="${L[n]}" stroke="${c}" stroke-width="${s}"${d ? ` stroke-dasharray="${d.join(' ')}" opacity=".6"` : ''}/>`).join('')}${L.tie ? `<circle cx="${f(L.tie[0])}" cy="${f(L.tie[1])}" r="1.3" stroke="#111" stroke-width=".3"/>` : ''}</g>
${L.words.map(word).join('')}
<text x="${MARGIN}" y="${y}">${name} · ${sheet + 1}/${plan.sheets}</text><g stroke-width=".25" fill="none"><path d="M62 ${y - 1}h9" stroke="#111"/><path d="M84 ${y - 1}h9" stroke="#111" stroke-dasharray="2 1.2"/><path d="M121 ${y - 1}h9" stroke="#c2210b" stroke-dasharray="3 .8 .6 .8"/><path d="M${w - MARGIN - 50} ${y - 2.5}v3m0 -1.5h50m0 -1.5v3" stroke="#111"/></g><text y="${y}"><tspan x="73">cut</tspan><tspan x="95">fold away</tspan><tspan x="132">towards</tspan></text><text x="${w - MARGIN - 50}" y="${y + 3.6}" font-size="2.2">50 mm. If not, print at 100%</text></svg>`;
}

// From the paper body to flat pieces on sheets, in millimetres: where to cut, where to put glue tabs, how to lay it all out.
// A net is seen from its printed side, y up. Each side of the creature is one or more pieces; the band between them is a strip.
export const PAPERS = { a4: { w: 210, h: 297, name: 'A4' }, letter: { w: 215.9, h: 279.4, name: 'US Letter' } };
export const MARGIN = 8, HEAD = 15, TAB = 7;

const sub = (a, b) => a.map((v, k) => v - b[k]), dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = a => Math.hypot(...a), unit = a => { const l = len(a) || 1; return a.map(v => v / l); };
const dice = seed => () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; };

// Two convex shapes, allowed to touch: true if they share more than `slack` mm in every direction
export function overlap(p, q, slack = 0.05) {
  for (const s of [p, q]) for (let i = 0; i < s.length; i++) {
    const a = s[i], b = s[(i + 1) % s.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-6) continue; const nx = (b[1] - a[1]) / l, ny = -(b[0] - a[0]) / l;
    let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity; for (const v of p) { const d = v[0] * nx + v[1] * ny; if (d < p0) p0 = d; if (d > p1) p1 = d; } for (const v of q) { const d = v[0] * nx + v[1] * ny; if (d < q0) q0 = d; if (d > q1) q1 = d; }
    if (Math.min(p1, q1) - Math.max(p0, q0) <= slack) return false;
  }
  return true;
}
const box = pts => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of pts) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; } return [a, b, c, d]; };
const apart = (p, q) => p[2] <= q[0] || q[2] <= p[0] || p[3] <= q[1] || q[3] <= p[1];
const spin = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return p.map(([x, y]) => [x * c - y * s, x * s + y * c]); };
function snug(pts) { // the turn that makes the bounding box smallest
  let best = null; for (let k = 0; k < 36; k++) { const a = k * Math.PI / 72, b = box(spin(pts, a)), w = b[2] - b[0], h = b[3] - b[1]; if (!best || w * h < best.w * best.h) best = { a, w, h }; } return best;
}

function prepare(body) {
  const { V, F } = body, edges = new Map();
  const faces = F.map((f, i) => {
    const P = f.v.map(v => V[v]), n = unit(cross(sub(P[1], P[0]), sub(P.at(-1), P[0]))), x = unit(sub(P[1], P[0])), y = cross(n, x), flat = P.map(p => [dot(sub(p, P[0]), x), dot(sub(p, P[0]), y)]);
    f.v.forEach((a, e) => { const b = f.v[(e + 1) % f.v.length], k = a < b ? `${a},${b}` : `${b},${a}`; if (!edges.has(k)) edges.set(k, []); edges.get(k).push([i, e]); });
    return { i, part: f.part, v: f.v, n, flat };
  });
  for (const [k, s] of edges) { // how far the paper bends here: positive folds away from the printed side
    const [[f, e], [g]] = s, A = V[F[f].v[e]], B = V[F[f].v[(e + 1) % F[f].v.length]], d = unit(sub(B, A)); edges.set(k, { sides: s, fuss: body.fuss[f][e], length: len(sub(B, A)), bend: Math.atan2(dot(cross(faces[f].n, faces[g].n), d), dot(faces[f].n, faces[g].n)) });
  }
  return { faces, edges };
}
// Move shape q so that its edge a→b lies on the segment A→B
const lay = (pts, a, b, A, B) => { const t = Math.atan2(B[1] - A[1], B[0] - A[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(t), s = Math.sin(t); return pts.map(([x, y]) => [A[0] + (x - a[0]) * c - (y - a[1]) * s, A[1] + (x - a[0]) * s + (y - a[1]) * c]); };

// Grow pieces by joining faces across their longest shared edges first, so the glue lines stay short. A join that would make the paper overlap or outgrow the sheet is left as a cut
function unfoldSide(faces, edges, ids, room, wobble, r) {
  const piece = new Map(), at = new Map(), inside = new Set(ids); for (const i of ids) { const p = { faces: [i] }; piece.set(i, p); at.set(i, { pts: faces[i].flat, box: box(faces[i].flat) }); }
  const joins = [], open = [...edges.entries()].filter(([, e]) => e.sides.every(([f]) => inside.has(f))).map(([k, e]) => ({ k, e, w: e.length * (1 + wobble * (r() - 0.5)) * (1 + 14 * e.fuss) })).sort((a, b) => b.w - a.w);
  for (const { k, e } of open) {
    let [[f, a], [g, b]] = e.sides, P = piece.get(f), Q = piece.get(g); if (P === Q) continue; if (P.faces.length < Q.faces.length) { [f, a, g, b] = [g, b, f, a];[P, Q] = [Q, P]; }
    const pf = at.get(f).pts, pg = at.get(g).pts, A = pf[(a + 1) % pf.length], B = pf[a], a0 = pg[b], b0 = pg[(b + 1) % pg.length], moved = Q.faces.map(i => { const pts = lay(at.get(i).pts, a0, b0, A, B); return { i, pts, box: box(pts) }; });
    if (moved.some(m => P.faces.some(i => { const o = at.get(i); return !apart(o.box, m.box) && overlap(o.pts, m.pts); }))) continue;
    const s = snug([...P.faces.flatMap(i => at.get(i).pts), ...moved.flatMap(m => m.pts)]); if (Math.min(s.w, s.h) > room[0] - TAB || Math.max(s.w, s.h) > room[1] - TAB) continue;
    for (const m of moved) { at.set(m.i, m); piece.set(m.i, P); P.faces.push(m.i); } joins.push(k);
  }
  const joined = new Set(joins), pieces = [...new Set(piece.values())]; return { pieces, at, joined, cut: open.reduce((s, { k, e }) => s + (joined.has(k) ? 0 : e.length * (1 + 14 * e.fuss)), 0) };
}

// A glue tab on edge a→b, outside the shape: as large as fits between its neighbours
function tabOn(a, b, others, boxes) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]), x = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [x[1], -x[0]]; let best = null;
  for (const d of [TAB, 5.5, 4, 3]) for (const p of [1.0, 0.72, 0.5, 0.34, 0.2]) for (const q of [1.0, 0.72, 0.5, 0.34, 0.2]) { // steepness of the two ends
    const s = d / Math.tan(p), t = d / Math.tan(q); let D = d, S = s, U = t; if (s + t > l * 0.8) { const f = l * 0.8 / (s + t); D *= f; S *= f; U *= f; } if (D < 1.8) continue;
    const size = D * (l - (S + U) / 2); if (best && size <= best.size) continue;
    const at = (u, v) => [a[0] + x[0] * u + n[0] * v, a[1] + x[1] * u + n[1] * v], pts = [at(0, 0), at(S, D), at(l - U, D), at(l, 0)], bb = box(pts); if (others.some((o, k) => !apart(bb, boxes[k]) && overlap(pts, o, 0.15))) continue; best = { size, pts };
  }
  return best && best.pts;
}

// How many slits of this side would have no room for a tab
function bareSlits(u, edges, inside) {
  const home = new Map(); for (const p of u.pieces) { p.s = p.faces.map(i => u.at.get(i).pts); p.b = p.faces.map(i => u.at.get(i).box); for (const i of p.faces) home.set(i, p); } let bare = 0;
  for (const [k, e] of edges) { if (u.joined.has(k) || !e.sides.every(([f]) => inside.has(f))) continue; let best = null; for (const [f, a] of e.sides) { const p = home.get(f), q = u.at.get(f).pts, t = tabOn(q[a], q[(a + 1) % q.length], p.s, p.b); if (t && (!best || polyArea(t) > best.area)) best = { p, t, area: polyArea(t) }; } if (best) { best.p.s.push(best.t); best.p.b.push(box(best.t)); } else bare++; }
  return bare;
}

export function unfold(body, paper = 'a4', { tries = 160 } = {}) {
  const { faces, edges } = prepare(body), { R, N } = body, { w, h } = PAPERS[paper], room = [w - 2 * MARGIN, h - MARGIN - HEAD - 2], r = dice(4711), left = faces.filter(f => f.part === 'left').map(f => f.i), half = left.length, inside = new Set(left);
  let best = null;
  for (let k = 0; k < tries; k++) { const u = unfoldSide(faces, edges, left, room, k ? 0.2 + 1.6 * (k / tries) ** 2 : 0, r); u.score = u.pieces.length * 60 + u.cut; if (best && u.score > best.score) continue; u.score += 40 * bareSlits(u, edges, inside); if (!best || u.score < best.score) best = u; }
  const twin = v => v < R ? v + R : v < 2 * R ? v - R : v < 2 * R + N ? v + N : v - N, key = (a, b) => a < b ? `${a},${b}` : `${b},${a}`;
  const pieces = [], add = (part, list) => { const p = { part, faces: list, tabs: [], id: pieces.length }; pieces.push(p); return p; };
  // Children hang on the face they were folded from; the biggest face in the middle is the root
  const hang = (list, joined) => {
    const c = [0, 1].map(k => list.reduce((s, f) => s + f.pts.reduce((t, p) => t + p[k], 0) / f.pts.length, 0) / list.length), mid = f => Math.hypot(...[0, 1].map(k => f.pts.reduce((t, p) => t + p[k], 0) / f.pts.length - c[k])), root = list.reduce((a, b) => mid(b) < mid(a) ? b : a), by = new Map(list.map(f => [f.i, f])), out = [root]; root.parent = -1;
    for (let k = 0; k < out.length; k++) { const f = out[k], v = faces[f.i].v; v.forEach((a, e) => { const b = v[(e + 1) % v.length], id = key(a, b), E = edges.get(id), g = by.get(E.sides.find(s => s[0] !== f.i)[0]); if (!joined.has(id) || !g || g.parent !== undefined) return; g.parent = k; g.hinge = [f.pts[e], f.pts[(e + 1) % v.length]]; g.bend = E.bend; out.push(g); }); }
    return out;
  };
  for (const p of best.pieces.sort((a, b) => b.faces.length - a.faces.length)) {
    add('left', hang(p.faces.map(i => ({ i, pts: best.at.get(i).pts })), best.joined));
  }
  // The other side is the same net in a mirror
  const joinedRight = new Set([...best.joined].map(k => key(...k.split(',').map(v => twin(+v)))));
  for (const p of best.pieces) add('right', hang(p.faces.map(i => ({ i: i + half, pts: best.at.get(i).pts.map(([x, y]) => [-x, y]).reverse() })), joinedRight));
  // The band: unrolled from where it needs the fewest strips
  const quad = i => faces[2 * half + (i % R + R) % R], strips = (from, longest) => { const out = []; let run = [], length = 0; for (let k = 0; k < R; k++) { const q = quad(from + k), l = Math.max(len(sub(body.V[q.v[0]], body.V[q.v[3]])), 0); if (length + l > longest && run.length) { out.push(run); run = []; length = 0; } run.push((from + k) % R); length += l; } out.push(run); return out; };
  const span = run => run.reduce((s, i) => s + len(sub(body.V[quad(i).v[0]], body.V[quad(i).v[3]])), 0), most = room[1] - 2 * TAB - 4, fair = span([...Array(R).keys()]), least = Math.ceil(fair / most);
  let plan = null; for (const cap of [Math.min(most, fair / least * 1.12), most]) for (let s = 0; s < R; s++) { const p = strips(s, cap), v = body.V[s], score = p.length * 1000 + v[1] + Math.max(...p.map(span)) - Math.min(...p.map(span)); if (!plan || score < plan.score) plan = { score, runs: p }; }
  const order = plan.runs.flat(), number = new Map(order.map((e, k) => [e, k + 1])), stripJoins = new Set();
  for (const run of plan.runs) {
    let list = [], prev = null;
    for (const i of run) { const f = quad(i); let pts = f.flat; if (prev) pts = lay(pts, pts[0], pts[1], prev[3], prev[2]); // the quad's first edge is its near end, the third its far end
      if (prev && list.some(o => overlap(o.pts, pts))) { add('band', list); list = []; pts = f.flat; } if (list.length) stripJoins.add(key(f.v[0], f.v[1])); list.push({ i: f.i, pts }); prev = pts; }
    add('band', list);
  }
  for (const p of pieces) if (p.part === 'band') p.faces = hang(p.faces, stripJoins);

  // Glue: the band carries every tab along its sides, the slits get theirs where there is room
  const home = new Map(); for (const p of pieces) for (const f of p.faces) home.set(f.i, [p, f]);
  let letter = 0, bare = 0; const name = k => (k > 25 ? String.fromCharCode(64 + (k / 26 | 0)) : '') + String.fromCharCode(65 + k % 26), solid = new Map(pieces.map(p => [p, { s: p.faces.map(f => f.pts), b: p.faces.map(f => box(f.pts)) }])), marks = [];
  const cuts = [...edges.entries()].filter(([k, e]) => { const [P, f] = home.get(e.sides[0][0]), [Q, g] = home.get(e.sides[1][0]); return !(P === Q && (P.faces[g.parent] === f || P.faces[f.parent] === g)); });
  const seams = cuts.map(([k, e]) => { const kinds = e.sides.map(([f]) => faces[f].part), rim = kinds.includes('band') && kinds.some(p => p !== 'band'); return { e, rim, band: kinds.every(p => p === 'band'), mirror: kinds.includes('right') && !rim, kinds }; }).sort((a, b) => b.rim - a.rim);
  for (const s of seams) {
    const spots = s.e.sides.map(([f, e]) => { const [p, g] = home.get(f), n = g.pts.length; return { p, g, a: g.pts[e], b: g.pts[(e + 1) % n], part: faces[f].part, f }; }); if (s.rim) spots.sort((a, b) => (b.part === 'band') - (a.part === 'band'));
    const label = s.rim ? String(number.get(faces[spots[0].f].i - 2 * half)) : s.band ? '' : name(letter++); let placed = null;
    const options = spots.map(o => { const all = solid.get(o.p), pts = tabOn(o.a, o.b, all.s, all.b); return pts && { o, pts, area: Math.abs((pts[1][0] - pts[0][0]) * (pts[2][1] - pts[0][1])) + polyArea(pts) * 1000 }; });
    placed = s.rim ? options.find(Boolean) : options.filter(Boolean).sort((a, b) => b.area - a.area)[0];
    if (placed) { const { o, pts } = placed, all = solid.get(o.p); all.s.push(pts); all.b.push(box(pts)); o.p.tabs.push({ parent: o.p.faces.indexOf(o.g), hinge: [o.a, o.b], bend: s.e.bend, pts, label }); } else { bare++; }
    for (const o of spots) if (!placed || o !== placed.o) marks.push({ piece: o.p, a: o.a, b: o.b, label, bare: !placed });
  }
  for (const p of pieces) p.marks = marks.filter(m => m.piece === p);
  const sheets = pack(pieces, paper); return { pieces, sheets, paper, bare, seams: seams.length, folds: pieces.reduce((s, p) => s + p.faces.filter(f => f.parent >= 0 && Math.abs(f.bend) > 0.05).length, 0), faces: faces.length, edges, number };
}
const polyArea = p => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

// Lay the pieces out on as few sheets as they need: biggest first, each in the highest free place. Sets piece.sheet and piece.place (turn, then shift; y up, 0 at the sheet's bottom left)
function pack(pieces, paper) {
  const { w, h } = PAPERS[paper], S = 1.5, W = Math.floor((w - 2 * MARGIN) / S), H = Math.floor((h - MARGIN - HEAD) / S), sheets = [];
  const cover = polys => { // the cells a piece needs, with a finger's room for scissors
    const b = box(polys.flat()), pad = 1.4, cw = Math.ceil((b[2] - b[0] + 2 * pad) / S), ch = Math.ceil((b[3] - b[1] + 2 * pad) / S), rows = Array.from({ length: ch }, () => []);
    const m = new Uint8Array(cw * ch); for (const p of polys) { const bb = box(p), i0 = Math.floor((bb[0] - b[0]) / S), i1 = Math.min(cw - 1, Math.ceil((bb[2] - b[0] + 2 * pad) / S)), j0 = Math.floor((b[3] - bb[3]) / S), j1 = Math.min(ch - 1, Math.ceil((b[3] - bb[1] + 2 * pad) / S)); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { if (m[j * cw + i]) continue; const x = b[0] - pad + (i + 0.5) * S, y = b[3] + pad - (j + 0.5) * S; if (near(p, x, y) < pad + S * 0.5) m[j * cw + i] = 1; } }
    for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) if (m[j * cw + i]) rows[j].push(i); return { cw, ch, rows, b, pad };
  };
  const list = pieces.map(p => { const polys = [...p.faces, ...p.tabs].map(f => f.pts); return { p, polys, area: polys.reduce((s, q) => s + polyArea(q), 0), turn: snug(polys.flat()) }; }).sort((a, b) => b.area - a.area);
  for (const o of list) {
    const tall = o.turn.w > o.turn.h ? o.turn.a + Math.PI / 2 : o.turn.a, shapes = [0, 1, 2, 3].map(k => { const a = tall + k * Math.PI / 2; return { a, c: cover(o.polys.map(q => spin(q, a))) }; }); let spot = null;
    for (let s = 0; s <= sheets.length && !spot; s++) {
      if (s === sheets.length) sheets.push(new Uint8Array(W * H)); const g = sheets[s];
      for (const { a, c } of shapes) for (let y = 0; y + c.ch <= H && (!spot || y + c.ch <= spot.end); y++) for (let x = 0; x + c.cw <= W; x++) { if (spot && y + c.ch >= spot.end && x >= spot.x) break; if (c.rows.every((row, j) => { const o = (y + j) * W + x; for (const i of row) if (g[o + i]) return false; return true; })) { spot = { s, a, c, x, y, end: y + c.ch }; break; } }
      if (!spot && s === sheets.length - 1 && !g.some(Boolean)) { spot = { s, a: shapes[0].a, c: shapes[0].c, x: 0, y: 0 }; o.p.tooBig = true; }
    }
    const { c, x, y } = spot; if (!o.p.tooBig) c.rows.forEach((row, j) => { for (const i of row) sheets[spot.s][(y + j) * W + x + i] = 1; });
    o.p.sheet = spot.s; o.p.place = { turn: spot.a, x: MARGIN + x * S + c.pad - c.b[0], y: h - HEAD - y * S - c.pad - c.b[3] };
  }
  return sheets.length;
}
function near(p, x, y) { // distance to a convex polygon, 0 inside
  let d = Infinity, pos = 0, neg = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], ux = b[0] - a[0], uy = b[1] - a[1], s = ux * (y - a[1]) - uy * (x - a[0]); if (s > 0) pos++; else neg++; const t = Math.max(0, Math.min(1, ((x - a[0]) * ux + (y - a[1]) * uy) / (ux * ux + uy * uy || 1))); d = Math.min(d, Math.hypot(a[0] + ux * t - x, a[1] + uy * t - y)); } return pos && neg ? d : 0;
}
export const onSheet = ({ turn, x, y }) => { const c = Math.cos(turn), s = Math.sin(turn); return ([u, v]) => [u * c - v * s + x, u * s + v * c + y]; };

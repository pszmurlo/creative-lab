// What lies on the table: one entry per gallery piece, built from that piece's own output.
// Units are millimetres. Each object is modelled round its own centre: x east, y north, z up off the table.
// atlas.webp holds the print art, captured from the pieces themselves. scene.json holds where each print sits in it
// (atlas.rects, in pixels), the title's letters (Anton), the layers of Street Diorama's card kit and Brick Block's bricks.
// To put a new piece on the table: add its print with tools/table/bake.mjs, an entry to PIECES and a place in both LAYOUTS.
// A gallery row without an entry here still works; it is just not on the table.
import { CAST, LAMP } from './light.js';
import { GAP, makeLetter, RIM } from '../sun-letter/letter.mjs';
import { layers as shadowLayers, rise as shadowRise, size as shadowSize } from '../double-shadow/model.mjs';

const TAU = Math.PI * 2;
export const MAT = { solid: 0, sheet: 1, scan: 2, screen: 3, mask: 4, table: 5, ink: 6, cast: 7, glass: 8 };

// sRGB hex to the linear 0–1 triple the shader works in
const lin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const hex = h => [1, 3, 5].map(i => lin(parseInt(h.slice(i, i + 2), 16) / 255));
const INK = hex('#161616'), RED = hex('#e2331a'), CARD = hex('#f1eee6'), PAPER = hex('#f7f5ef'), WOOD = hex('#d8b98a'), BRASS = hex('#c9a24a');

/* ---------- Mesh builder ---------- */
export class Mesh {
  constructor(atlas) { this.v = []; this.i = []; this.parts = []; this.atlas = atlas; this.n = 0; }
  // Everything added until the next part() belongs to this part; pose(state) returns its local matrix, or null when it never moves
  part(pose = null) {
    const last = this.parts.at(-1);
    if (last) last.count = this.i.length - last.first;
    this.parts.push({ first: this.i.length, count: 0, pose });
  }
  end() { const last = this.parts.at(-1); if (last) last.count = this.i.length - last.first; }
  vert(p, n, uv, c, m) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], c[0], c[1], c[2], m); return this.n++; }
  uv(name) {
    const [W, H] = this.atlas.size, [x, y, w, h] = this.atlas.rects[name];
    return (u, v) => [(x + u * w) / W, (y + v * h) / H]; // v runs down, like the artwork
  }
  tri(a, b, c) { this.i.push(a, b, c); }
  // Four corners in order; uvs is an atlas name mapped from the first corner (top left), running to the second (top right)
  quad(p, c, art = null, m = MAT.solid) {
    const a = sub(p[1], p[0]), b = sub(p[3], p[0]), n = norm(cross(b, a)), f = art ? this.uv(art) : () => [0, 0];
    const q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v], k) => this.vert(p[k], n, f(u, v), c, art ? m || MAT.sheet : m));
    this.tri(q[0], q[2], q[1]); this.tri(q[0], q[3], q[2]);
  }
  box(x0, y0, z0, x1, y1, z1, c, top = c, bottom = false) {
    const P = (x, y, z) => [x, y, z];
    this.quad([P(x0, y1, z1), P(x1, y1, z1), P(x1, y0, z1), P(x0, y0, z1)], top);
    this.quad([P(x0, y0, z1), P(x1, y0, z1), P(x1, y0, z0), P(x0, y0, z0)], c);
    this.quad([P(x1, y1, z1), P(x0, y1, z1), P(x0, y1, z0), P(x1, y1, z0)], c);
    this.quad([P(x0, y1, z1), P(x0, y0, z1), P(x0, y0, z0), P(x0, y1, z0)], c);
    this.quad([P(x1, y0, z1), P(x1, y1, z1), P(x1, y1, z0), P(x1, y0, z0)], c);
    if (bottom) this.quad([P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0)], c);
  }
  // A flat shape with holes, raised from z0 to z1. shape: { r: rings of flat x, y pairs, t: triangles over all of them }
  prism(shape, at, z0, z1, side, top = side, m = MAT.solid) {
    const first = this.n;
    for (const r of shape.r) for (let k = 0; k < r.length; k += 2) {
      const [x, y] = at(r[k], r[k + 1]);
      this.vert([x, y, z1], [0, 0, 1], [0, 0], top, m);
    }
    for (let k = 0; k < shape.t.length; k += 3) this.tri(first + shape.t[k], first + shape.t[k + 1], first + shape.t[k + 2]);
    if (z1 - z0 < 0.05) return;
    for (const r of shape.r) for (let k = 0, n = r.length; k < n; k += 2) {
      const a = at(r[k], r[k + 1]), b = at(r[(k + 2) % n], r[(k + 3) % n]);
      this.quad([[...a, z1], [...b, z1], [...b, z0], [...a, z0]], side, null, m);
    }
  }
  cylinder(cx, cy, r, z0, z1, c, top = c, seg = 12) {
    const ring = Array.from({ length: seg }, (_, k) => [Math.cos(k / seg * TAU), Math.sin(k / seg * TAU)]);
    const a = ring.map(([x, y]) => [this.vert([cx + r * x, cy + r * y, z0], [x, y, 0], [0, 0], c, 0), this.vert([cx + r * x, cy + r * y, z1], [x, y, 0], [0, 0], c, 0)]);
    const t = ring.map(([x, y]) => this.vert([cx + r * x, cy + r * y, z1], [0, 0, 1], [0, 0], top, 0));
    for (let k = 0; k < seg; k++) {
      const n = (k + 1) % seg;
      this.tri(a[k][0], a[n][0], a[n][1]); this.tri(a[k][0], a[n][1], a[k][1]);
      if (k > 1) this.tri(t[0], t[k - 1], t[k]);
    }
  }
  // A printed sheet w × h lying on the table. lift(u, v) is its height in mm: paper is never quite flat
  sheet(art, w, h, { x = 0, y = 0, z = 0.4, rot = 0, lift = () => 0, nx = 14, ny = 14, bend = null, m = MAT.sheet, c = [1, 1, 1] } = {}) {
    const f = art ? this.uv(art) : (u, v) => [u * w, v * h], cs = Math.cos(rot), sn = Math.sin(rot), e = 1e-3, first = this.n;
    const at = (u, v) => {
      const [px, py, pz] = bend ? bend((u - 0.5) * w, (0.5 - v) * h) : [(u - 0.5) * w, (0.5 - v) * h, lift(u, v)];
      return [x + px * cs - py * sn, y + px * sn + py * cs, z + pz];
    };
    for (let j = 0; j <= ny; j++) for (let k = 0; k <= nx; k++) {
      const u = k / nx, v = j / ny;
      this.vert(at(u, v), norm(cross(sub(at(u + e, v), at(u - e, v)), sub(at(u, v - e), at(u, v + e)))), f(u, v), c, m);
    }
    for (let j = 0; j < ny; j++) for (let k = 0; k < nx; k++) {
      const a = first + j * (nx + 1) + k, b = a + nx + 1;
      this.tri(a, b, b + 1); this.tri(a, b + 1, a + 1);
    }
  }
  disc(art, r, z, rArt = r, seg = 56, m = MAT.sheet) { // rArt: the radius at the edge of the artwork
    const f = this.uv(art), first = this.n;
    this.vert([0, 0, z], [0, 0, 1], f(0.5, 0.5), [1, 1, 1], m);
    for (let k = 0; k <= seg; k++) {
      const x = Math.cos(k / seg * TAU) * r, y = Math.sin(k / seg * TAU) * r;
      this.vert([x, y, z], [0, 0, 1], f(0.5 + x / rArt / 2, 0.5 - y / rArt / 2), [1, 1, 1], m);
      if (k) this.tri(first, first + k, first + k + 1);
    }
  }
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };

/* ---------- Small matrices for moving parts (column-major) ---------- */
export const rotZ = (a, x = 0, y = 0, z = 0) => [Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1, 0, x, y, z, 1];
export const move = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
// Any turn, given where the x, y and z axes end up
const axes = (x, y, z, at) => [...x, 0, ...y, 0, ...z, 0, ...at, 1];
// Turn about the y axis through (x, z): the plane the automaton's crank and arm move in. Positive lifts +x
const rotY = (a, x, y, z) => [Math.cos(a), 0, Math.sin(a), 0, 0, 1, 0, 0, -Math.sin(a), 0, Math.cos(a), 0, x, y, z, 1];

/* ---------- Paper shapes ---------- */
// One corner lifts, the rest lies flat. c picks the corner: 0 top left, 1 top right, 2 bottom right, 3 bottom left
const corner = (mm, c, reach = 0.55) => (u, v) => {
  const a = c === 0 || c === 3 ? u : 1 - u, b = c < 2 ? v : 1 - v, d = Math.max(0, 1 - (a + b) / reach);
  return mm * d * d;
};
const plus = (...f) => (u, v) => f.reduce((s, g) => s + g(u, v), 0);
// Thermal paper remembers the roll: both ends curl up
const roll = (h, r, flat) => (px, py) => {
  const over = Math.max(0, Math.abs(py) - flat), a = over / r;
  return [px, Math.sign(py) * (Math.min(Math.abs(py), flat) + r * Math.sin(a)), r * (1 - Math.cos(a))];
};
// A booklet standing on its bottom edge, opened by `open` radians, spine towards the reader and covers outwards
function booklet(M, front, back, w, h, open, inner = PAPER) {
  const pages = 4;
  for (let k = 0; k <= pages; k++) {
    const a = Math.PI / 2 + (k / pages - 0.5) * open, wide = k === 0 || k === pages ? w : w - 1.2;
    const [dx, dy] = [Math.cos(a) * wide, Math.sin(a) * wide];
    if (k === 0) M.quad([[0, 0, h], [dx, dy, h], [dx, dy, 0], [0, 0, 0]], [1, 1, 1], front, MAT.sheet);
    else if (k === pages) M.quad([[dx, dy, h], [0, 0, h], [0, 0, 0], [dx, dy, 0]], [1, 1, 1], back, MAT.sheet);
    else M.quad([[0, 0, h - 0.6], [dx, dy, h - 0.6], [dx, dy, 0], [0, 0, 0]], inner);
  }
}

/* ---------- The pieces ---------- */
// size: the footprint in mm (w, d) and the height, for hit areas and the light's frustum
// clock: it moves with the time of day, so the light round it has to be worked out again when the hour changes
export const PIECES = {
  'paper-sundial': {
    size: [186, 132, 56],
    build(M, scene, env) {
      M.part(); // the plate printed for the zone's current offset, so the dial reads the clock on the wall
      M.box(-93, -66, 0, 93, 66, 1.4, CARD);
      M.sheet(env.dst ? 'sundial1' : 'sundial0', 186, 132, { z: 1.6, nx: 1, ny: 1 });
      // The gnomon stands on the noon line: its sloping edge rises at the latitude and points at the pole
      const hub = 66 - 100, h = 56, dx = h / Math.tan(env.lat * Math.PI / 180), t = 0.35;
      const A = [0, hub, 1.6], B = [0, hub + dx, 1.6], C = [0, hub + dx, 1.6 + h], W = (p, s) => [p[0] + s * t, p[1], p[2]];
      const face = s => { const n = [s, 0, 0], q = [A, B, C].map(p => M.vert(W(p, s), n, [0, 0], CARD, 0)); M.tri(q[0], q[1], q[2]); };
      face(-1); face(1);
      M.quad([W(A, -1), W(A, 1), W(C, 1), W(C, -1)], RED);
      M.quad([W(C, -1), W(C, 1), W(B, 1), W(B, -1)], CARD);
    },
  },
  'double-shadow': {
    size: [150, 238, 118],
    build(M) {
      // A white card leans behind the bricks to catch the shadow: when the sun is due south it is a cat, upright and in proportion
      M.part(() => move(0, 17, 0));
      M.quad([[-75, 102, 102], [75, 102, 102], [75, 0, 0], [-75, 0, 0]], hex('#fbfaf6')); M.quad([[-20, 102, 0], [20, 102, 0], [20, 102, 101], [-20, 102, 101]], CARD);
      M.part(() => move(0, -51, 0));
      const u = 8, half = shadowSize * u / 2, top = hex('#c6d77c'), side = hex('#a9bb5c'), stud = hex('#d4e189');
      M.box(-half, -half, 0, half, half, 3.2, hex('#8d9a78'), hex('#b4bf9e'));
      const all = shadowLayers.flat(), filled = new Set(all.flatMap(b => { const c = []; for (let x = b.x; x < b.x + b.w; x++) for (let y = b.y; y < b.y + b.d; y++) c.push(`${x},${y},${b.z}`); return c; }));
      for (let x = 0; x < shadowSize; x++) for (let y = 0; y < shadowSize; y++) if (!filled.has(`${x},${y},0`)) M.cylinder((x + 0.5) * u - half, (y + 0.5) * u - half, 2.4, 3.2, 4.9, hex('#a3ae8d'), hex('#bcc7a6'), 7);
      for (const b of all) {
        const z = 3.2 + b.z * shadowRise * u, g = 0.12;
        M.box(b.x * u - half + g, b.y * u - half + g, z, (b.x + b.w) * u - half - g, (b.y + b.d) * u - half - g, z + shadowRise * u - 0.15, side, top, true);
        for (let x = b.x; x < b.x + b.w; x++) for (let y = b.y; y < b.y + b.d; y++) if (!filled.has(`${x},${y},${b.z + 1}`)) M.cylinder((x + 0.5) * u - half, (y + 0.5) * u - half, 2.4, z + shadowRise * u - 0.15, z + shadowRise * u + 1.7, side, stud, 7);
      }
    },
  },
  'brick-block': {
    size: [192, 192, 62],
    build(M, scene) {
      M.part();
      const u = 8, ph = 3.2, { colors, list } = scene.bricks, half = 96, used = new Set();
      const rgb = colors.map(c => hex(BRICK[c]));
      for (let k = 0; k < list.length; k += 8) for (let x = list[k]; x < list[k] + list[k + 3]; x++) for (let y = list[k + 1]; y < list[k + 1] + list[k + 4]; y++) used.add(`${x},${y},${list[k + 2]}`);
      for (let k = 0; k < list.length; k += 8) {
        const [x, y, z, w, d, h, c, kind] = list.slice(k, k + 8), g = 0.1;
        // y counts from the back of the plate, which is north
        M.box(x * u - half + g, half - (y + d) * u + g, z * ph, (x + w) * u - half - g, half - y * u - g, (z + h) * ph - 0.08, rgb[c]);
        if (kind < 2) for (let i = x; i < x + w; i++) for (let j = y; j < y + d; j++) if (!used.has(`${i},${j},${z + h}`)) M.cylinder((i + 0.5) * u - half, half - (j + 0.5) * u, 2.4, (z + h) * ph - 0.08, (z + h) * ph + 1.7, rgb[c], rgb[c], 7);
      }
    },
  },
  'diorama': {
    size: [160, 160, 20],
    build(M, scene) {
      M.part();
      M.box(-80, -80, 0, 80, 80, 1.9, CARD);
      M.sheet('kit', 160, 160, { z: 2, nx: 1, ny: 1 });
      const at = (x, y) => [x / 10 - 80, 80 - y / 10], edge = hex('#d9d3c5');
      scene.kit.forEach((layer, k) => { for (const s of layer) M.prism(s, at, 2 + k * 2, 3.9 + k * 2, edge, PAPER); });
    },
  },
  'paper-automaton': {
    size: [74, 60, 128],
    build(M, scene, env) {
      const C = env.Cam, spec = C.sanitizeSpec({ motion: 'wave' }), g = C.frameGeometry(spec), fig = C.figureShapes('wave');
      const hw = g.boxW / 2, hd = g.boxD / 2, kraft = hex('#e6dcc6'), figure = hex('#fbf8f0');
      const th = s => (s.crank - 0.25) * TAU;
      // An open-fronted box, so the cam shows
      M.part();
      M.box(-hw, hd - 1, 0, hw, hd, g.boxH, kraft); M.box(-hw, -hd, 0, -hw + 1, hd, g.boxH, kraft); M.box(hw - 1, -hd, 0, hw, hd, g.boxH, kraft);
      M.box(-hw, -hd, g.boxH - 1, hw, hd, g.boxH, kraft, kraft, true); M.box(-hw, -hd, 0, hw, -hd + 1, 9, kraft);
      const slab = (pts, y0, y1, c) => { // an outline in the x–z plane, given a thickness in y
        const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
        for (const y of [y0, y1]) { const n = [0, y === y0 ? -1 : 1, 0], o = M.vert([cx, y, cz], n, [0, 0], c, 0), q = pts.map(p => M.vert([p[0], y, p[1]], n, [0, 0], c, 0)); q.forEach((a, k) => M.tri(o, a, q[(k + 1) % q.length])); }
        pts.forEach((p, k) => { const b = pts[(k + 1) % pts.length]; M.quad([[p[0], y0, p[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [p[0], y1, p[1]]], c); });
      };
      slab(fig.body.outline.map(([x, z]) => [x, z + g.boxH]), 4, 5, figure);
      M.part(s => rotY(-th(s), 0, 0, g.axleY));
      slab(C.sampleCamProfile(spec, 72).points.map(p => [p.x, -p.y]), -1, 1, hex('#fffdf8'));
      const arm = g.crankArm;
      M.box(-2, -hd - 5, -2, 2, 2, 2, INK, INK, true); M.box(-3, -hd - 6, -3, arm + 3, -hd - 3, 3, INK, INK, true);
      M.box(arm - 3.5, -hd - 16, -3.5, arm + 3.5, -hd - 5, 3.5, RED, RED, true);
      const lift = s => C.figurePose(spec, s.crank * TAU);
      M.part(s => move(0, 0, lift(s).liftMm));
      M.box(-1, -1, g.axleY + spec.baseR + 1, 1, 1, g.boxH + C.ROD.standUp, WOOD); M.box(-6, -2, g.axleY + spec.baseR, 6, 2, g.axleY + spec.baseR + 1.2, RED);
      const lv = fig.levers[0];
      M.part(s => rotY(lift(s).leverDeg * Math.PI / 180, lv.pin[0], 0, g.boxH + lv.pin[1]));
      slab(lv.outline, 1.6, 2.8, RED);
    },
  },
  'shared-hour': {
    size: [140, 140, 8], clock: true,
    build(M) {
      M.part(); M.cylinder(0, 0, 70, 0, 1.2, CARD, CARD, 56); M.disc('dial0', 70, 1.4);
      M.part(s => rotZ(-s.mins / 1440 * TAU)); // the window turns to the hour in Szczecin
      dialTop(M);
    },
  },
  'scanimation': {
    size: [216, 150, 3],
    build(M) {
      M.part(); M.sheet(null, 210, 144, { m: MAT.scan, nx: 1, ny: 1, z: 0.4 });
      M.part(s => move(s.slide, 0, 0)); M.sheet(null, 210, 144, { m: MAT.mask, nx: 1, ny: 1, z: 1.6 });
    },
  },
  'light-brush': {
    size: [146, 73, 9],
    build(M) { M.part(); M.box(-73, -36.5, 0, 73, 36.5, 8, hex('#2b2b2d'), hex('#0b0b0c')); M.sheet('brush', 130, 65, { z: 8.2, nx: 1, ny: 1, m: MAT.screen }); },
  },
  'poster-machine': {
    size: [200, 240, 8],
    build(M) {
      M.part();
      M.sheet('poster1', 148, 210, { x: -20, y: 9, rot: 0.13, lift: corner(9, 0) });
      M.sheet('poster2', 148, 210, { x: 20, y: 7, rot: -0.12, z: 1.4, lift: corner(10, 1) });
      M.sheet('poster3', 148, 210, { x: 0, y: -8, rot: 0.015, z: 2.6, lift: plus(corner(14, 2, 0.6), corner(4, 0, 0.4)) });
    },
  },
  'life-almanac': {
    size: [297, 210, 105],
    build(M) {
      M.part(); M.sheet('almanacback', 297, 210, { lift: plus(corner(9, 1, 0.4), corner(6, 3, 0.4)) });
      M.part(() => rotZ(-0.5, 70, 40, 0.4)); booklet(M, 'almanac0', 'almanac1', 74, 105, 1.25);
    },
  },
  'zine': {
    size: [150, 106, 10],
    build(M) {
      M.part(); // open at a spread; each page bows up from the fold
      const bow = s => (u, v) => 7 * Math.sin(Math.PI * Math.min(1, (s ? u : 1 - u) * 1.15 + 0.02)) ** 1.2 * (1 - 0.35 * (s ? u : 1 - u));
      M.sheet('zine1', 74, 105, { x: -37, lift: bow(false) }); M.sheet('zine2', 74, 105, { x: 37, lift: bow(true) });
    },
  },
  'pocket-wilderness': { size: [110, 70, 90], build(M) { M.part(() => rotZ(-0.5, -8, -28, 0)); booklet(M, 'wild', null, 62.5, 90, 1.5); } },
  'impossible-group-photo': {
    size: [214, 44, 80],
    build(M) {
      M.part();
      const w = 60, a = 0.5, dx = Math.cos(a) * w, dy = Math.sin(a) * w;
      for (let k = 0; k < 4; k++) {
        const x0 = (k - 2) * dx, y0 = k % 2 ? dy / 2 : -dy / 2;
        M.quad([[x0, y0, 80], [x0 + dx, -y0, 80], [x0 + dx, -y0, 0], [x0, y0, 0]], [1, 1, 1], `group${k}`);
      }
    },
  },
  'paintings': {
    size: [150, 92, 12],
    build(M) {
      M.part();
      const gold = hex('#b48a46'), dark = hex('#8a6430');
      [-39, 39].forEach((x, k) => {
        const [w, h, f] = [30, 40, 6];
        M.box(x - w - f, h, 0, x + w + f, h + f, 9, dark, gold); M.box(x - w - f, -h - f, 0, x + w + f, -h, 9, dark, gold);
        M.box(x - w - f, -h, 0, x - w, h, 9, dark, gold); M.box(x + w, -h, 0, x + w + f, h, 9, dark, gold);
        M.sheet(`paint${k}`, 60, 80, { x, z: 4, nx: 1, ny: 1 });
      });
    },
  },
  'parking': {
    size: [297, 210, 22],
    build(M) {
      M.part(); M.sheet('parking', 297, 210, { lift: plus(corner(10, 0, 0.4), corner(5, 2, 0.35)) });
      // A 1:64 die-cast car, starting where the stencil says: 4.5 m is 71 mm
      M.part(() => rotZ(Math.PI, 96, 52, 0.6)); car(M);
    },
  },
  'punch-card': { size: [214, 41, 12], build(M) { M.part(); M.sheet('punch', 214, 41, { nx: 30, ny: 2, lift: (u) => 9 * Math.max(0, (u - 0.62) / 0.38) ** 2 + 7 * Math.max(0, (0.25 - u) / 0.25) ** 2 }); } },
  'tap': {
    size: [44, 138, 2],
    build(M) { [0, 1, 2].forEach(k => { M.part(() => rotZ([0.1, -0.16, 0.05][k], 0, 47 - k * 47, 0)); M.cylinder(0, 0, 19.6, 0, 0.8, CARD, CARD, 40); M.disc(`tap${k}`, 19.6, 0.95, 20, 40); }); },
  },
  'ascii-mirror': { size: [58, 250, 14], build: receipt('ascii', 58, 257, 26, 96) },
  'dither': { size: [58, 196, 14], build: receipt('strip', 58, 201, 30, 74) },
  'morning-slip': { size: [58, 114, 12], build: receipt('slip', 58, 116, 24, 40) },
  'overhead-receipt': { size: [70, 205, 14], build: receipt('overhead', 70, 210, 28, 78) },
  'moodboard': flat('mood', 148, 210, plus(corner(9, 1, 0.45), corner(4, 3, 0.35))),
  'acoustic-postcard': flat('post', 148, 103, (u, v) => 3.2 * (2 * u - 1) ** 2),
  'city-score': flat('city', 210, 297, plus(corner(10, 1, 0.4), corner(8, 3, 0.35))),
  'shadow-plotter': flat('shadow', 210, 297, plus(corner(12, 0, 0.4), corner(6, 2, 0.35))),
  'sunprint': flat('sun', 100, 150, (u, v) => 5 * (2 * v - 1) ** 2),
  'morphogenesis': flat('morpho', 210, 149, plus(corner(9, 1, 0.45), corner(5, 3, 0.4))),
  'phonograph-card': flat('phono', 148, 105, plus(corner(6, 1, 0.5), corner(9, 3, 0.45))),
  'night-sky': {
    size: [164, 164, 5], clock: true,
    build(M, scene, env) {
      M.part(s => rotZ(env.starTurn(s.mins))); // the star disc turns under the mask to the sky over Szczecin at that hour
      M.cylinder(0, 0, 82, 0, 0.6, CARD, CARD, 72); M.disc('stardisc', 82, 0.8, 82, 72);
      // The mask is cut for the zone's current offset. South is towards the reader, as you hold it facing the midday sun
      M.part(() => rotZ(Math.PI)); M.sheet(env.dst ? 'starmask1' : 'starmask0', 142.4, 142.4, { z: 2.4, nx: 1, ny: 1 });
      M.cylinder(0, 0, 3.4, 2.4, 3.6, BRASS, hex('#dcb75c'), 16);
    },
  },
  'solar-canticle': {
    size: [146, 62, 44], clock: true,
    build(M, scene, env) {
      // A phone on a stand, playing today: the score's own axes, with the sun's path over Szczecin drawn in for this date
      const tilt = 36 * Math.PI / 180, on = [[1, 0, 0], [0, Math.cos(tilt), Math.sin(tilt)], [0, -Math.sin(tilt), Math.cos(tilt)]];
      const lean = (x = 0, y = 0, z = 0) => axes(...on, [x, -31 + (36.5 + y) * on[1][1] + z * on[2][1], (36.5 + y) * on[1][2] + z * on[2][2]]);
      M.part(() => lean()); M.box(-73, -36.5, 0, 73, 36.5, 8, hex('#2b2b2d'), hex('#0b0b0c'), true);
      M.sheet('canticle', 130, 65, { z: 8.2, nx: 1, ny: 1, m: MAT.screen });
      M.quad([[-20, 20, 0], [20, 20, 0], [20, -10, -42], [-20, -10, -42]], hex('#3a3a3d')); M.quad([[20, 20, 0], [-20, 20, 0], [-20, -10, -42], [20, -10, -42]], hex('#3a3a3d'));
      const [bx, by, bw] = scene.atlas.rects.canticle, [sx, sy, sw, sh] = scene.atlas.rects.score, k = 130 / bw;
      const X = m => ((sx - bx) + (60 + m / 1440 * 880) / 1000 * sw) * k - 65, Y = y => 32.5 - ((sy - by) + y / 380 * sh) * k, high = alt => Y(180 - alt / 90 * 120);
      const paint = (p, art) => M.quad(p, [1, 1, 1], art, MAT.screen), pt = Array.from({ length: 97 }, (_, i) => [X(i * 15), high(env.sunHeight(i * 15))]);
      for (let i = 1; i < pt.length; i++) {
        const [a, b] = [pt[i - 1], pt[i]], zero = Y(180), l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / l * 0.5, ny = (b[0] - a[0]) / l * 0.5;
        if (a[1] > zero || b[1] > zero) paint([[a[0], Math.max(a[1], zero), 8.4], [b[0], Math.max(b[1], zero), 8.4], [b[0], zero, 8.4], [a[0], zero, 8.4]], 'score-day');
        paint([[a[0] + nx, a[1] + ny, 8.6], [b[0] + nx, b[1] + ny, 8.6], [b[0] - nx, b[1] - ny, 8.6], [a[0] - nx, a[1] - ny, 8.6]], 'score-line');
      }
      const at = s => env.sunClock(s.mins);
      M.part(s => lean(X(at(s)))); paint([[-0.4, Y(60), 8.8], [0.4, Y(60), 8.8], [0.4, Y(300), 8.8], [-0.4, Y(300), 8.8]], 'score-now');
      M.part(s => lean(X(at(s)), high(env.sunHeight(at(s))), 0)); M.disc('score-now', 2, 9, 60, 16, MAT.screen);
    },
  },
  'flipbook': {
    size: [116, 50, 78],
    build(M) {
      // Twenty leaves of 95 × 50 mm in a binder clip, caught mid-flick: leaves already gone stand up in a fan
      const left = -37, hinge = -23, n = 20, thick = 0.25;
      const strip = (art, a, b, z, nx, lift = () => 0) => { // the part of a leaf between a and b, measured from the hinge
        const f = M.uv(art), first = M.n;
        for (let k = 0; k <= nx; k++) for (const v of [0, 1]) { const x = a + (b - a) * k / nx, d = (lift(x + 0.1) - lift(x - 0.1)) / 0.2; M.vert([x, 25 - v * 50, z + lift(x)], norm([-d, 0, 1]), f((x + hinge - left) / 95, v), [1, 1, 1], MAT.sheet); }
        for (let k = 0; k < nx; k++) { const q = first + k * 2; M.tri(q, q + 1, q + 3); M.tri(q, q + 3, q + 2); }
      };
      M.part(() => move(hinge, 0, 0));
      M.box(left - hinge, -25, 0, 0, 25, n * thick, PAPER); strip('leaf0', left - hinge, 0, n * thick + 0.05, 1);
      // The clip: a black steel wedge and its two wire arms, folded back
      const [x0, x1, w] = [-24, -8, 16], top = n * thick + 0.4, back = 13;
      M.quad([[x0, w, back], [x1, w, top], [x1, -w, top], [x0, -w, back]], INK); M.quad([[x0, w, back], [x0, -w, back], [x0, -w, 0], [x0, w, 0]], INK);
      for (const s of [-1, 1]) M.quad(s < 0 ? [[x0, -w, back], [x1, -w, top], [x1, -w, 0], [x0, -w, 0]] : [[x1, w, top], [x0, w, back], [x0, w, 0], [x1, w, 0]], INK);
      const wire = hex('#b9bcc0');
      for (const y of [-9, 7.6]) M.box(-35, y, 3, x0, y + 1.4, 4.4, wire, wire, true); M.box(-36.4, -9, 3, -35, 9, 4.4, wire, wire, true);
      for (let k = 0; k < n; k++) {
        const z = (n - 1 - k) * thick;
        M.part(s => { const t = Math.min(1, Math.max(0, (s.flick - k) / 3)); return rotY(t * t * (3 - 2 * t) * (112 - 2.4 * k) * Math.PI / 180, hinge, 0, z); });
        strip(`leaf${k}`, 0, 95 + left - hinge, 0.2, 8, x => 3.5 * (x / 81) ** 2);
      }
    },
  },
  'sun-letter': {
    size: [240, 134, 168], clock: true,
    build(M) {
      // A letter taped to a pane of glass, seen from the room. The sun over the table is never behind it, but the lamp is:
      // this one is cut for the lamp's direction, so it opens when the sun has gone down
      const turn = 0.45, lean = 0.08, [c, s, cl, sl] = [Math.cos(turn), Math.sin(turn), Math.cos(lean), Math.sin(lean)];
      const right = [c, s, 0], up = [-s * sl, c * sl, cl], room = cross(right, up), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], lamp = norm(LAMP.dir);
      const letter = makeLetter({ message: { text: 'Good night' }, sunSlope: [dot(lamp, right) / dot(lamp, room), dot(lamp, up) / dot(lamp, room)] });
      const w = letter.W / 2, h = letter.H / 2, foot = 8 * s, stand = axes(right, up, room, [-foot, -20 * c, 14 + (h + RIM) * cl]), card = hex('#e9e5da');
      M.part(() => rotZ(turn, -foot, -20 * c)); M.box(-124, -14, 0, 124, 16, 13, WOOD, hex('#e2c79c'));
      M.part(() => stand);
      const pane = [[-122, h + RIM + 3, -0.6], [122, h + RIM + 3, -0.6], [122, -h - RIM - 2, -0.6], [-122, -h - RIM - 2, -0.6]]; M.quad(pane, hex('#dfeef2'), null, MAT.glass); M.quad([...pane].reverse(), hex('#dfeef2'), null, MAT.glass);
      const flange = (x0, y0, x1, y1) => M.box(x0, y0, -0.3, x1, y1, 0.3, card, card, true);
      flange(-w - RIM, h, w + RIM, h + RIM); flange(-w - RIM, -h - RIM, w + RIM, -h); flange(-w - RIM, -h, -w, h); flange(w, -h, w + RIM, h);
      M.box(-w, -h, 0, w, h, GAP, card, hex('#8f8b84')); // the print on the far side greys the paper; its windows show paler
      const spots = (list, z, r, color) => { for (const [x, y] of list) M.quad([[x - r, y + r, z], [x + r, y + r, z], [x + r, y - r, z], [x - r, y - r, z]], color); };
      spots(letter.back, GAP + 0.15, letter.window * 0.45, hex('#c9c5bb'));
      const open = s => dot(s.light, lamp) > 0.999;
      M.part(s => (open(s) ? stand : new Array(16).fill(0))); spots(letter.back.slice(0, letter.count), GAP + 0.4, 1.25, [10, 7.4, 3.9]);
    },
  },
  'paper-creature': {
    size: [135, 110, 100],
    build(M, scene) {
      // The cat from its own felt-tip drawing, folded and glued, a little turned towards you
      const { v, uv, f, band, dye } = scene.creature, R = band.length, at = M.uv('creature'), a = 0.42, [c, s] = [Math.cos(a), Math.sin(a)], put = ([x, y, z]) => [x * c + z * s, x * s - z * c, y], white = [1, 1, 1];
      M.part();
      for (const t of f) { const p = t.map(k => put(v[k])), n = norm(cross(sub(p[1], p[0]), sub(p[2], p[0]))); M.tri(...t.map((k, i) => M.vert(p[i], n, at(...uv[k]), white, MAT.sheet))); }
      band.forEach((q, i) => { const p = q.map(k => put(v[k])), n = norm(cross(sub(p[1], p[0]), sub(p[2], p[0]))), [A, B] = [dye[i], dye[(i + 1) % R]].map(d => d.map(x => lin(x / 255))), k = p.map((o, j) => M.vert(o, n, [0, 0], j === 0 || j === 1 ? A : B, MAT.solid)); M.tri(k[0], k[1], k[2]); M.tri(k[0], k[2], k[3]); });
    },
  },
  'bent-light': {
    size: [120, 120, 131], clock: true,
    build(M) {
      // The glass and the grey card it draws on, on a mount that follows the sun. The picture is only light: it is worked out
      // from the rays traced through the glass, wherever they land, so it blurs with the sun's disc (or the lamp's)
      const H = 69, R = 47, half = CAST.throwMm / 2, w = CAST.size / 2, dark = hex('#26262a'), steel = hex('#8d9196');
      const across = s => { const [x, y] = s.light, l = Math.hypot(x, y) || 1; return y > 0 ? [y / l, -x / l, 0] : [-y / l, x / l, 0]; };
      M.part(); M.cylinder(0, 0, 36, 0, 3, INK, INK, 40);
      M.part(s => { const a = across(s); return rotZ(Math.atan2(a[1], a[0])); });
      M.box(-56, -6, 3, 56, 6, 6, steel, steel);
      for (const s of [-1, 1]) { const [a, b] = [s * 51, s * 56].sort((p, q) => p - q); M.box(a, -5, 6, b, 5, H + 5, steel, steel); const [c, d] = [s * 56, s * 60].sort((p, q) => p - q); M.box(c, -6, H - 6, d, 6, H + 6, RED, RED, true); }
      M.part(s => { const a = across(s); return axes(a, cross(s.light, a), s.light, [0, 0, H]); });
      for (const s of [-1, 1]) { const [a, b] = [s * 47, s * 49].sort((p, q) => p - q); M.box(a, -4, -half - 2, b, 4, half + 1, BRASS, BRASS, true); const [c, d] = [s * 49, s * 51].sort((p, q) => p - q); M.box(c, -2, -2, d, 2, 2, steel, steel, true); }
      // Glass and picture are turned in the mount so that the picture stands upright for you
      const up = [0, 0.883, 0.469];
      M.part(s => { const x = norm(cross(up, s.light)); return axes(x, cross(s.light, x), s.light, [0, 0, H]); });
      M.cylinder(0, 0, R, -half - 2, -half - 0.1, CARD, CARD, 48);
      const o = M.vert([0, 0, -half], [0, 0, 1], [0, 0], hex('#b4b4b2'), MAT.cast);
      for (let k = 0; k <= 48; k++) { const x = R * Math.cos(k / 48 * TAU), y = R * Math.sin(k / 48 * TAU), v = M.vert([x, y, -half], [0, 0, 1], [x, y], hex('#b4b4b2'), MAT.cast); if (k) M.tri(o, v - 1, v); }
      M.quad([[-R, R, -half - 2.1], [R, R, -half - 2.1], [R, -R, -half - 2.1], [-R, -R, -half - 2.1]].map(([x, y, z]) => [x * 0.7, y * 0.7, z]).reverse(), CARD);
      // The dark card: a round one with a square window
      const rim = Array.from({ length: 49 }, (_, k) => { const a = k / 48 * TAU, c = Math.cos(a), s = Math.sin(a), q = w / Math.max(Math.abs(c), Math.abs(s)); return [[R * c, R * s], [q * c, q * s]]; });
      for (let k = 1; k < rim.length; k++) {
        const [[a, b], [c, d]] = [rim[k - 1], rim[k]], z = half;
        M.quad([[...a, z], [...c, z], [...d, z], [...b, z]], dark); M.quad([[...c, z - 1.4], [...a, z - 1.4], [...b, z - 1.4], [...d, z - 1.4]], dark); M.quad([[...c, z], [...a, z], [...a, z - 1.4], [...c, z - 1.4]], dark);
      }
      const clear = hex('#dfeef2'), g = (z, f) => { const p = [[-w, w, z], [w, w, z], [w, -w, z], [-w, -w, z]]; M.quad(f ? p : p.reverse(), clear, null, MAT.glass); };
      g(half, true); g(half - 5, false);
      [[[-w, w], [w, w]], [[w, w], [w, -w]], [[w, -w], [-w, -w]], [[-w, -w], [-w, w]]].forEach(([a, b]) => M.quad([[...a, half], [...b, half], [...b, half - 5], [...a, half - 5]], clear, null, MAT.glass));
    },
  },
};

function flat(art, w, h, lift) { return { size: [w, h, 10], build(M) { M.part(); M.sheet(art, w, h, { lift }); } }; }
function receipt(art, w, h, r, flatHalf) { return M => { M.part(); M.sheet(art, w, h, { nx: 2, ny: 40, bend: roll(h, r, flatHalf) }); }; }

// The top disc has a pointer tab and a cut-out window; its outline comes from shared-hour (radius 58, tab to 64.5, window 7.5° either side)
function dialTop(M) {
  const f = M.uv('dial1'), R = 65, z = 3.4, tab = 8 * Math.PI / 180;
  const win = [[-2.2, 17], [2.2, 17], [7, 55], [-7, 55]];
  const put = (x, y) => M.vert([x, y, z], [0, 0, 1], f(0.5 + x / R / 2, 0.5 - y / R / 2), [1, 1, 1], MAT.sheet);
  const outer = a => { const d = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))), r = d < tab ? 58 + 6.5 * (1 - d / tab) : 58; return [Math.sin(a) * r, Math.cos(a) * r]; };
  // Strips from the window's edge out to the rim, all the way round
  const inner = a => { // where a ray at this bearing from the window's middle leaves the window
    const o = [0, 36], d = [Math.sin(a), Math.cos(a)]; let best = 1e9;
    win.forEach((p, k) => { const q = win[(k + 1) % 4], e = [q[0] - p[0], q[1] - p[1]], den = d[0] * e[1] - d[1] * e[0]; if (Math.abs(den) < 1e-9) return; const w = [p[0] - o[0], p[1] - o[1]], t = (w[0] * e[1] - w[1] * e[0]) / den, s = (w[0] * d[1] - w[1] * d[0]) / den; if (t > 0 && s >= -1e-6 && s <= 1 + 1e-6) best = Math.min(best, t); });
    return [o[0] + d[0] * best, o[1] + d[1] * best];
  };
  const seg = 180, rows = [];
  for (let k = 0; k <= seg; k++) {
    const a = k / seg * TAU, i = inner(a), o = [0, 36], d = [Math.sin(a), Math.cos(a)];
    const b = o[1] * d[1], t = -b + Math.sqrt(b * b - (o[1] ** 2 - 58 ** 2)), rim = [d[0] * t, 36 + d[1] * t], out = outer(Math.atan2(rim[0], rim[1]));
    rows.push([put(...i), put(...out)]);
    if (k) { M.tri(rows[k - 1][0], rows[k][1], rows[k - 1][1]); M.tri(rows[k - 1][0], rows[k][0], rows[k][1]); }
  }
  M.cylinder(0, 0, 3.2, z, z + 1.8, hex('#c9a24a'), hex('#dcb75c'), 16);
}

function car(M) {
  const body = RED, glass = hex('#1d2429'), L = 71, W = 28;
  const prof = [[-35, 5], [-35, 12], [-31, 14.5], [-19, 15.5], [-9, 22], [12, 22], [23, 15.5], [33, 13.5], [35.5, 10], [35.5, 5]];
  const pt = (k, s) => [prof[k][0], s * (W / 2 - (prof[k][1] > 16 ? 3 : 0)), prof[k][1]];
  for (let k = 0; k < prof.length - 1; k++) M.quad([pt(k, 1), pt(k + 1, 1), pt(k + 1, -1), pt(k, -1)], k === 3 || k === 5 ? glass : body);
  for (const s of [-1, 1]) {
    const q = prof.map((_, k) => M.vert(pt(k, s), [0, s, 0.12], [0, 0], body, 0)), o = M.vert([0, s * W / 2, 10], [0, s, 0], [0, 0], body, 0);
    q.forEach((a, k) => M.tri(o, a, q[(k + 1) % q.length]));
    M.quad([[-15, s * 13.4, 16.4], [18, s * 13.4, 16.4], [11, s * 11.4, 21], [-9, s * 11.4, 21]], glass);
    for (const x of [-L / 2 + 14, L / 2 - 14]) { // wheels, axis across the car
      const ring = Array.from({ length: 14 }, (_, k) => [x + 5.6 * Math.cos(k / 14 * TAU), 5.6 + 5.6 * Math.sin(k / 14 * TAU)]);
      const c = M.vert([x, s * (W / 2 + 0.5), 5.6], [0, s, 0], [0, 0], INK, 0), v = ring.map(p => M.vert([p[0], s * (W / 2 + 0.5), p[1]], [0, s, 0], [0, 0], INK, 0));
      v.forEach((a, k) => M.tri(c, a, v[(k + 1) % 14]));
      ring.forEach((p, k) => { const b = ring[(k + 1) % 14]; M.quad([[p[0], s * (W / 2 + 0.5), p[1]], [b[0], s * (W / 2 + 0.5), b[1]], [b[0], s * (W / 2 - 4), b[1]], [p[0], s * (W / 2 - 4), p[1]]], INK); });
    }
  }
}

// Brick colours, from brick-room/models.js
const BRICK = { white: '#f4f4f4', lightgray: '#a0a5a9', darkgray: '#6c6e68', black: '#1b2a34', red: '#c91a09', tan: '#e4cd9e', lightblue: '#9fc3e9', green: '#237841', sandgreen: '#a0bcac' };

/* ---------- The title, cut from thick card ---------- */
export function buildTitle(M, scene, words, height) {
  for (const { text, x, y, cap } of words) {
    let pen = x;
    for (const ch of text) {
      if (ch === ' ') { pen += cap * 0.22; continue; }
      const g = scene.letters[ch], left = pen, k = cap / 1000, dot = ch === '.', col = hex('#ff3b1f');
      for (const s of g.p) M.prism(s, (a, b) => [left + a * k, y + b * k], 0, height, col, col, dot ? MAT.solid : MAT.ink);
      pen += g.w * k;
    }
  }
}

/* ---------- Where things lie ---------- */
// at: slug → [x, y] of the bottom left corner of its footprint, in mm from the table's bottom left corner.
// Everything is at true size, so the layouts are packed like a real table: tall things at the back, the sundial in the open.
export const LAYOUTS = {
  wide: {
    w: 1860, d: 1000,
    title: [{ text: 'CREATIVE LAB.', x: 36, y: 672, cap: 268 }],
    at: {
      'shadow-plotter': [30, 20], 'morphogenesis': [30, 337], 'punch-card': [28, 508], 'impossible-group-photo': [28, 586],
      'parking': [282, 20], 'life-almanac': [282, 250], 'scanimation': [282, 482], 'tap': [520, 488],
      'poster-machine': [622, 20], 'brick-block': [626, 278], 'diorama': [642, 488],
      'moodboard': [864, 20], 'acoustic-postcard': [864, 250], 'sunprint': [864, 372], 'morning-slip': [978, 390], 'light-brush': [864, 546],
      'city-score': [1070, 20], 'zine': [1078, 337], 'bent-light': [1062, 528], 'flipbook': [1158, 462],
      'ascii-mirror': [1334, 20], 'overhead-receipt': [1410, 20], 'dither': [1498, 20], 'shared-hour': [1310, 300], 'paintings': [1310, 480], 'pocket-wilderness': [1340, 584],
      'double-shadow': [1478, 308], 'phonograph-card': [1686, 196], 'night-sky': [1682, 322], 'solar-canticle': [1690, 512], 'paper-sundial': [1638, 40], 'paper-automaton': [1760, 640], 'sun-letter': [1600, 775], 'paper-creature': [1618, 640],
    },
  },
  tall: {
    w: 640, d: 2191,
    title: [{ text: 'CREATIVE', x: 24, y: 2017, cap: 150 }, { text: 'LAB.', x: 24, y: 1846, cap: 150 }],
    at: {
      'shared-hour': [34, 24], 'paper-sundial': [222, 24], 'sunprint': [488, 18],
      'night-sky': [16, 200], 'phonograph-card': [190, 232], 'flipbook': [362, 206], 'solar-canticle': [350, 290], 'bent-light': [508, 218],
      'city-score': [20, 376], 'shadow-plotter': [246, 376], 'ascii-mirror': [474, 376], 'overhead-receipt': [548, 376],
      'parking': [20, 692], 'moodboard': [336, 692], 'morning-slip': [498, 692], 'dither': [566, 660],
      'life-almanac': [20, 920], 'poster-machine': [330, 920], 'tap': [566, 886], 'pocket-wilderness': [526, 1056],
      'brick-block': [20, 1180], 'diorama': [230, 1180], 'scanimation': [410, 1180],
      'morphogenesis': [20, 1392], 'acoustic-postcard': [248, 1366], 'zine': [246, 1486], 'double-shadow': [452, 1368],
      'punch-card': [18, 1560], 'impossible-group-photo': [18, 1634], 'light-brush': [250, 1616], 'paintings': [462, 1863], 'paper-automaton': [366, 1863], 'sun-letter': [392, 1676], 'paper-creature': [70, 1722],
    },
  },
};

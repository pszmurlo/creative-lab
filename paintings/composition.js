/* ---------- Fingerprints: same recipe as tools/build_index.py ---------- */
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const zscore = a => { const n = a.length; let m = 0; for (const v of a) m += v; m /= n; let s = 0; for (const v of a) s += (v - m) ** 2; s = Math.sqrt(s / n) || 1; return Float32Array.from(a, v => (v - m) / s); };
const flipL = a => { const o = new Float32Array(256); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) o[y * 16 + x] = a[y * 16 + 15 - x]; return o; };
const flipC = a => { const o = []; for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) o[y * 4 + x] = a[y * 4 + 3 - x]; return o; };
function lab([r, g, b]) {
  const f = c => { c /= 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; };
  const R = f(r), G = f(g), B = f(b);
  const X = (R * .4124 + G * .3576 + B * .1805) / .95047, Y = R * .2126 + G * .7152 + B * .0722, Z = (R * .0193 + G * .1192 + B * .9505) / 1.08883;
  const h = t => t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  return [116 * h(Y) - 16, 500 * (h(X) - h(Y)), 200 * (h(Y) - h(Z))];
}
const cells = bytes => { const o = []; for (let i = 0; i < 16; i++) o.push(lab([bytes[i * 3], bytes[i * 3 + 1], bytes[i * 3 + 2]])); return o; };
function preparePainting(p) {
  p.Lr = b64(p.L);
  p.Lz = zscore(p.Lr);
  p.Cl = cells(b64(p.C));
  p.LzF = flipL(p.Lz);
  p.ClF = flipC(p.Cl);
}

function fingerprint(source, w, h) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high';
  x.drawImage(source, 0, 0, 128, 128);
  const d = x.getImageData(0, 0, 128, 128).data;
  const L = new Uint8Array(256), C = new Uint8Array(48);
  for (let cy = 0; cy < 16; cy++) for (let cx = 0; cx < 16; cx++) {
    let s = 0; for (let y = 0; y < 8; y++) for (let x2 = 0; x2 < 8; x2++) { const i = ((cy * 8 + y) * 128 + cx * 8 + x2) * 4; s += (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000; }
    L[cy * 16 + cx] = Math.round(s / 64);
  }
  for (let cy = 0; cy < 4; cy++) for (let cx = 0; cx < 4; cx++) {
    const t = [0, 0, 0]; for (let y = 0; y < 32; y++) for (let x2 = 0; x2 < 32; x2++) { const i = ((cy * 32 + y) * 128 + cx * 32 + x2) * 4; t[0] += d[i]; t[1] += d[i + 1]; t[2] += d[i + 2]; }
    for (let k = 0; k < 3; k++) C[(cy * 4 + cx) * 3 + k] = Math.round(t[k] / 1024);
  }
  return { Lr: L, Lz: zscore(L), Cl: cells(C), ar: w / h };
}

// Lower is closer. Layout of light and dark dominates; colour and frame shape refine it.
function distance(a, p, flip) {
  const Lz = flip ? p.LzF : p.Lz, Cl = flip ? p.ClF : p.Cl;
  let dl = 0; for (let i = 0; i < 256; i++) dl += (a.Lz[i] - Lz[i]) ** 2; dl /= 256;
  let dc = 0; for (let i = 0; i < 16; i++) dc += Math.hypot(a.Cl[i][0] - Cl[i][0], a.Cl[i][1] - Cl[i][1], a.Cl[i][2] - Cl[i][2]); dc /= 16 * 100;
  const da = Math.abs(Math.log(a.ar / p.ar));
  return dl + .6 * dc + .6 * da;
}
const pct = d => Math.max(0, Math.round(100 * (1 - d / 2)));

function paintingCaption(p, flip) {
  const f = document.createDocumentFragment();
  const b = document.createElement('b'); b.textContent = p.t;
  const s = document.createElement('span'); s.textContent = `${p.a}${p.d ? ' · ' + p.d : ''}${flip ? ' · shown mirrored' : ''} · `;
  const a = document.createElement('a'); a.href = `https://www.metmuseum.org/art/collection/search/${p.id}`; a.textContent = 'The Met'; a.target = '_blank'; a.rel = 'noopener';
  s.append(a); f.append(b, s); return f;
}
function paintingImg(p, flip) {
  const img = new Image(); img.src = p.img; img.alt = `${p.t} by ${p.a}${flip ? ', mirrored' : ''}`; img.decoding = 'async';
  if (flip) img.className = 'flip';
  return img;
}

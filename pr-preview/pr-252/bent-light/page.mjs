// The page: pictures in, a worker that shapes the glass, the live view, and the files to make it.
import { SUN_RADIUS, solid, stl } from './optics.mjs';
import { Scene } from './scene.mjs';

const $ = id => document.getElementById(id), M = 256; // pictures are read at 256 × 256: the sun's own blur is coarser than that
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const state = { size: 80, throwMm: 140, index: 1.54, dark: 6, high: 10, view: 'table', name: 'magdalen' };
let picture = 0, pixels = null, glass = null, scene = null, job = 0, from = 0, anim = 0;

/* ---------- Pictures ---------- */
const linear = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
function take(source, w, h, name, crop = null) { // the middle square of anything drawable, as linear light
  const c = Object.assign(document.createElement('canvas'), { width: M, height: M }), g = c.getContext('2d', { willReadFrequently: true });
  const [x, y, s] = crop || [(w - Math.min(w, h)) / 2, (h - Math.min(w, h)) / 2, Math.min(w, h)];
  g.fillStyle = '#fff'; g.fillRect(0, 0, M, M); g.imageSmoothingQuality = 'high'; g.drawImage(source, x, y, s, s, 0, 0, M, M);
  const d = g.getImageData(0, 0, M, M).data, px = new Float64Array(M * M);
  let lo = 1, hi = 0;
  for (let k = 0; k < px.length; k++) { px[k] = 0.2126 * linear(d[k * 4]) + 0.7152 * linear(d[k * 4 + 1]) + 0.0722 * linear(d[k * 4 + 2]); lo = Math.min(lo, px[k]); hi = Math.max(hi, px[k]); }
  if (hi - lo < 0.02) { say('That picture is one flat tone, so there is nothing for the light to draw. Try one with light and dark parts.', true); return; }
  pixels = px; picture++; state.name = name; shape();
}
const say = (text, bad = false) => { $('status').textContent = text; $('status').classList.toggle('err', bad); };
const picked = id => ['s1', 's2'].forEach(s => $(s).setAttribute('aria-pressed', s === id));
async function sample(id) {
  const img = $(id).querySelector('img');
  try { await img.decode(); } catch { say('The sample didn’t load. Open a photo of your own instead.', true); return; }
  picked(id); say('Your photo stays on this device.'); take(img, img.naturalWidth, img.naturalHeight, id === 's1' ? 'magdalen' : 'laugh');
}
async function openFile(file) {
  if (!file) return;
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { say('This file isn’t a picture the browser can read. Try a JPEG or PNG.', true); return; }
  picked(null); say(`Using ${file.name}, the middle square.`); take(bmp, bmp.width, bmp.height, file.name.replace(/\.[^.]*$/, '').replace(/[^\w-]+/g, '-').slice(0, 40) || 'photo'); bmp.close();
}
$('s1').onclick = () => sample('s1'); $('s2').onclick = () => sample('s2');
$('open').onclick = () => $('file').click();
$('file').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
const stage = $('stage');
stage.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('over'); });
stage.addEventListener('dragleave', () => stage.classList.remove('over'));
stage.addEventListener('drop', e => { e.preventDefault(); stage.classList.remove('over'); openFile(e.dataTransfer.files[0]); });

let stream = null;
const stopCam = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; $('camBox').hidden = $('camBtns').hidden = true; $('cam').hidden = false; };
$('cam').onclick = async () => {
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } } }); }
  catch { say('No camera here, or it wasn’t allowed. You can open a photo instead.', true); return; }
  $('video').srcObject = stream; await $('video').play(); $('camBox').hidden = $('camBtns').hidden = false; $('cam').hidden = true; say('Fill the middle of the frame with your face, lit from one side.'); $('shot').focus();
};
$('camStop').onclick = () => { stopCam(); say('Your photo stays on this device.'); $('cam').focus(); };
$('shot').onclick = () => { const v = $('video'); if (!v.videoWidth) return; picked(null); take(v, v.videoWidth, v.videoHeight, 'portrait'); stopCam(); say('Using the photo you just took.'); $('cam').focus(); };
addEventListener('pagehide', stopCam);

/* ---------- Shaping, in a worker ---------- */
const worker = new Worker(new URL('worker.mjs', import.meta.url), { type: 'module' });
let running = false, again = false;
function shape() { // one job at a time; while one runs, only the newest settings wait
  if (!pixels) return;
  if (running) { again = true; return; }
  running = true; again = false; $('busy').hidden = false; $('busy').value = 0;
  worker.postMessage({ id: ++job, pixels, m: M, picture, dark: state.dark / 100, size: state.size, throwMm: state.throwMm, index: state.index });
}
worker.onerror = () => { running = false; $('busy').hidden = true; say('The glass could not be worked out. Reload the page to try again.', true); };
worker.onmessage = ({ data }) => {
  if (data.progress) { $('busy').value = data.progress; return; }
  running = false;
  if (again) { shape(); return; }
  $('busy').hidden = true;
  const first = !glass; glass = { ...data, size: state.size, index: state.index, throwMm: state.throwMm, expo: expose(data.light) };
  facts(); sheets(); $('stl').disabled = $('print').disabled = false;
  if (!scene) { flat(); return; }
  scene.setGlass(glass);
  $('height').max = Math.round(glass.throwMm * 2);
  if (first && !calm.matches) rise(2600); else if (!rising) lift(first || Math.abs(state.high - (state.focus || 0)) < 1.5 ? glass.throwMm : state.high);
  state.focus = glass.throwMm;
};
// Set the exposure as a camera would, by the brightest few per cent of the picture
const expose = light => { const v = Float32Array.from(light).sort(), peak = v[Math.floor(v.length * 0.975)] / (v.reduce((a, b) => a + b) / v.length); return Math.min(0.64, Math.max(0.3, 1.5 / peak)); };
const unit = (v, u) => [document.createTextNode(v), Object.assign(document.createElement('small'), { textContent: ` ${u}` })];
function facts() {
  $('fDeep').replaceChildren(...unit(glass.deep.toFixed(1), 'mm')); $('fVol').replaceChildren(...unit(glass.cm3.toFixed(0), 'cm³'));
  $('fSun').replaceChildren(...unit((2 * SUN_RADIUS * glass.throwMm).toFixed(1), 'mm')); $('fLike').replaceChildren(...unit(`${(Math.max(0, glass.like) * 100).toFixed(1)}%`, glass.kept < 0.97 ? `· ${Math.round((1 - glass.kept) * 100)}% of light lost` : ''));
  document.querySelectorAll('.mm').forEach(e => { e.textContent = glass.throwMm; }); $('torch').textContent = Math.round(glass.throwMm / (1 - glass.throwMm / 2000));
}

/* ---------- The view ---------- */
const canvas = $('view');
try { scene = new Scene(canvas); } catch { // no WebGL2: show the traced picture, which needs no graphics card
  canvas.hidden = $('views').hidden = $('heightBox').hidden = true; $('flat').hidden = false;
}
function flat() {
  const c = $('flat'), n = glass.n; c.width = c.height = n; const g = c.getContext('2d'), d = g.createImageData(n, n);
  let top = 0; for (const v of glass.light) top = Math.max(top, v);
  glass.light.forEach((v, k) => { const q = 255 * Math.min(1, v / (top * 0.6)) ** (1 / 2.2); d.data.set([q, q * 0.95, q * 0.85, 255], k * 4); }); g.putImageData(d, 0, 0);
}
let queued = 0;
const draw = () => { queued ||= requestAnimationFrame(() => { queued = 0; if (scene && glass) scene.draw({ from, glassView: state.view === 'glass', expo: glass.expo }); }); };
function lift(mm) {
  if (!glass) return;
  state.high = Math.min(glass.throwMm * 2, Math.max(10, mm)); $('height').value = state.high;
  const off = state.high - glass.throwMm, where = Math.abs(off) < 2 ? 'in focus' : off < 0 ? 'too low' : 'too high', text = `${Math.round(state.high)} mm, ${where}`;
  $('heightVal').textContent = text; $('height').setAttribute('aria-valuetext', text); $('focus').disabled = Math.abs(off) < 1;
  if (scene) { scene.setHeight(state.high); label(); draw(); }
}
function label() {
  const what = Math.abs(state.high - glass.throwMm) < 2 ? 'the light under it forms the picture' : 'the light under it is a blurred, bent version of the picture';
  canvas.setAttribute('aria-label', state.view === 'glass' ? `The shaped face of the glass, ${glass.deep.toFixed(1)} mm at its thickest, reflecting striped light` : `A clear square of glass in a dark card, ${Math.round(state.high)} mm above a sheet of paper in the sun: ${what}`);
}
function run(ms, step, done) { // one animation at a time
  cancelAnimationFrame(anim); if (done === undefined) rising = false; const t0 = performance.now(), ease = x => x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2;
  const tick = t => { const x = Math.min(1, Math.max(0, (t - t0) / ms)); step(ease(x)); if (x < 1) anim = requestAnimationFrame(tick); else done?.(); };
  anim = requestAnimationFrame(tick);
}
let rising = false;
const rise = ms => { const a = state.high; rising = true; run(ms, x => lift(a + (glass.throwMm - a) * x), () => { rising = false; }); }; // to the focus, wherever it is by then
$('height').addEventListener('input', e => { cancelAnimationFrame(anim); rising = false; let v = +e.target.value; if (Math.abs(v - glass?.throwMm) < 2) v = glass.throwMm; lift(v); });
$('focus').onclick = () => { if (!glass) return; if (calm.matches) lift(glass.throwMm); else rise(700); $('height').focus(); };
const press = (box, v) => box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === String(v)));
$('views').addEventListener('click', e => {
  const v = e.target.closest('button')?.dataset.v; if (!v || !glass) return;
  press($('views'), v); state.view = v; label(); const a = from, b = v === 'above' ? 1 : 0;
  if (v === 'glass' || calm.matches || a === b) { if (!rising) cancelAnimationFrame(anim); from = b; draw(); } else { const up = rising, low = state.high; run(1100, x => { from = a + (b - a) * x; if (up) lift(low + (glass.throwMm - low) * x); draw(); }); }
});
// Drag sideways to walk round the table; with a mouse, up and down changes the viewpoint. Arrow keys do the same
let drag = null;
const turn = (dx, dy) => { if (!scene) return; scene.az -= dx; scene.el = Math.min(1.35, Math.max(0.22, scene.el + dy)); draw(); };
canvas.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => { if (!drag) return; turn((e.clientX - drag[0]) * 0.008, e.pointerType === 'mouse' ? (e.clientY - drag[1]) * 0.006 : 0); drag = [e.clientX, e.clientY]; });
for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, () => { drag = null; });
canvas.addEventListener('keydown', e => { const k = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }[e.key]; if (k) { e.preventDefault(); turn(...k); } });
new ResizeObserver(() => {
  const r = Math.min(devicePixelRatio || 1, 2), w = Math.round(canvas.clientWidth * r), h = Math.round(canvas.clientHeight * r);
  if (!w || !h || canvas.width === w && canvas.height === h) return;
  canvas.width = w; canvas.height = h; if (scene && glass && scene.high) scene.draw({ from, glassView: state.view === 'glass', expo: glass.expo });
}).observe(canvas);
canvas.addEventListener('webglcontextlost', e => e.preventDefault());
canvas.addEventListener('webglcontextrestored', () => { scene = new Scene(canvas); if (glass) { scene.setGlass(glass); lift(state.high); } });

/* ---------- Settings ---------- */
let wait = 0;
const soon = () => { clearTimeout(wait); wait = setTimeout(shape, 160); };
const show = () => { $('darkVal').textContent = `${state.dark}% light`; $('throwVal').textContent = `${state.throwMm} mm`; };
$('dark').oninput = e => { state.dark = +e.target.value; show(); soon(); };
$('throw').oninput = e => { state.throwMm = +e.target.value; show(); soon(); };
$('size').addEventListener('click', e => { const v = e.target.closest('button')?.dataset.v; if (v) { state.size = +v; press($('size'), v); shape(); } });
$('mat').addEventListener('click', e => { const v = e.target.closest('button')?.dataset.v; if (v) { state.index = +v; $('index').value = v; press($('mat'), v); shape(); } });
$('index').onchange = e => { const v = Math.min(1.8, Math.max(1.3, +e.target.value || 1.54)); state.index = v; e.target.value = v; press($('mat'), v); shape(); };

/* ---------- Files ---------- */
$('stl').onclick = () => {
  const { t, n, size, throwMm } = glass, url = URL.createObjectURL(new Blob([stl(solid(t, n, size), `Bent Light ${size} mm, focus ${throwMm} mm`)], { type: 'model/stl' }));
  Object.assign(document.createElement('a'), { href: url, download: `bent-light-${state.name}-${size}mm-at-${throwMm}mm.stl` }).click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
};
$('print').onclick = () => print();
function sheets() { // A4 in millimetres
  const { size, throwMm } = glass, card = size + 60, cx = 105, sq = (s, cy, extra) => `<rect x="${cx - s / 2}" y="${cy - s / 2}" width="${s}" height="${s}" fill="none" stroke="#000" ${extra}/>`;
  const text = (x, y, t, s = 3.4, more = '') => `<text x="${x}" y="${y}" font-family="'Space Mono',monospace" font-size="${s}" ${more}>${t}</text>`, head = (t, sub) => `<text x="15" y="29" font-family="Anton,sans-serif" font-size="15">${t}</text>${text(15, 36, sub)}`;
  const check = `<path d="M15 279h50M15 277v4M65 277v4" fill="none" stroke="#000" stroke-width=".3"/>${text(15, 285, 'This line is 50 mm. If yours isn’t, print at 100 %.', 3)}`;
  const cy = 130, corner = s => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => { const x = cx + a * (s / 2 + 2.5), y = cy + b * (s / 2 + 2.5), l = s * 0.09; return `M${x - a * l} ${y}H${x}V${y - b * l}`; }).join('');
  const bar = Math.min(throwMm, 250), ruler = `<g transform="translate(196 272)"><path d="M0 0V${-bar}${Array.from({ length: Math.floor(bar / 10) + 1 }, (_, k) => `M0 ${-k * 10}h${k % 5 ? 2 : 4}`).join('')}" fill="none" stroke="#000" stroke-width=".3"/>${text(0, 0, `flat face of the glass: ${throwMm} mm from this sheet`, 3, `transform="translate(-2 0) rotate(-90)"`)}</g>`;
  const svg = (label, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 296.5" role="img" aria-label="${label}">${body}</svg>`;
  $('sheets').innerHTML = svg('Target sheet', head('TARGET', 'Lay this in the sun. The picture lands inside the corners.')
      + sq(card, cy, 'stroke-width=".3" stroke-dasharray="3 2"') + `<path d="${corner(size)}" fill="none" stroke="#000" stroke-width=".36"/>` + text(cx, cy + card / 2 + 6, 'Tilt card and target together until the card’s shadow fills the dashed square.', 3, 'text-anchor="middle"') + ruler + check)
    + svg('Card to cut out', head('CARD', 'Cut from dark card along both squares.')
      + sq(card, cy, 'stroke-width=".3"') + sq(size + 0.5, cy, 'stroke-width=".3"') + text(cx, cy, 'cut out', 3.4, 'text-anchor="middle"') + text(cx, cy + card / 2 - 12, `flat face up, ${throwMm} mm from the target`, 3.4, 'text-anchor="middle"') + check);
}

show(); sample('s1');

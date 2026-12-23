// The front page's table: every piece's own output, laid out on the page and lit by the sun over Szczecin right now.
// objects.js says what lies where, light.js draws it, and this file keeps the time, the links and the controls.
import { Light, mul } from './light.js';
import { Mesh, PIECES, LAYOUTS, buildTitle, move } from './objects.js';

const PLACE = { name: 'Szczecin', lat: 53.43, lon: 14.55, tz: 'Europe/Warsaw' };
const TILT = 62 * Math.PI / 180, FAR = 4600, RAD = Math.PI / 180;
const root = document.getElementById('table'), canvas = root.querySelector('canvas'), nav = root.querySelector('nav');
const slider = document.getElementById('hour'), says = document.getElementById('sun-says'), now = document.getElementById('hour-now');
const calm = matchMedia('(prefers-reduced-motion: reduce)'), dark = matchMedia('(prefers-color-scheme: dark)');
const url = f => new URL(f, import.meta.url);
const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error(`Could not load ${src}`)); document.head.append(s); });
const image = async src => createImageBitmap(await (await fetch(src)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });

const [[scene, pages]] = await Promise.all([fetch(url('scene.json')).then(r => r.json()).then(async s => [s, await Promise.all(s.atlas.pages.map(p => image(url(p.src))))]), script(url('../shared/solar.js')), script(url('../paper-automaton/cam.js'))]);
const { Solar, PaperAutomatonCam: Cam } = window;

/* ---------- The clock in Szczecin ---------- */
function clock(ms = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: PLACE.tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(ms).map(x => [x.type, +x.value]));
  const day = Date.UTC(p.year, p.month - 1, p.day), mins = p.hour * 60 + p.minute, offset = Math.round((day + mins * 6e4 - ms) / 6e4);
  return { mins, mer: offset / 4, dst: offset > 60, doy: Math.round((day - Date.UTC(p.year, 0, 1)) / 864e5) + 1, leap: Date.UTC(2024, p.month - 1, p.day) };
}
let today = clock(), live = true, mins = today.mins, shown = mins;
const sunAt = m => Solar.solarPos(PLACE.lat, PLACE.lon, today.mer, today.doy, m);
const hhmm = m => { const r = Math.round(m); return `${String(Math.floor(r / 60) % 24).padStart(2, '0')}:${String(r % 60).padStart(2, '0')}`; };

/* ---------- Light ---------- */
const css = name => { // a colour token from lab.css, as linear light
  const h = getComputedStyle(root).getPropertyValue(name).trim().slice(1), full = h.length === 3 ? h.replace(/./g, '$&$&') : h;
  return full.match(/../g).map(x => parseInt(x, 16) / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
};
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const LAMP = { dir: [-0.64, 0.42, 0.74], color: [1.35, 0.98, 0.62], spread: 0.045 };
function lighting(m) {
  const s = sunAt(m), up = Math.max(s.alt, 0), lamp = smooth(-1.2, -5, s.alt);
  // Air mass (Kasten–Young) says how much sun gets through, and how red it is; the sky's share is what it lost
  const air = 1 / (Math.sin(up * RAD) + 0.50572 * (up + 6.07995) ** -1.6364), beam = 1361 * 0.7 ** (air ** 0.678) * Math.sin(up * RAD) * smooth(-0.4, 0.6, s.alt);
  const tint = [0.09, 0.17, 0.33].map(t => Math.exp(-t * Math.min(air, 12) * 0.55)), blue = [0.74, 0.88, 1.16], haze = 14 + 75 * Math.sin(up * RAD) ** 0.6;
  const sun = tint.map(t => t / tint[1] * beam * (1 - lamp) + 0), sky = blue.map(c => c * haze * (1 - lamp));
  const bulb = LAMP.color.map(c => c * 60 * lamp), room = [0.95, 0.95, 1.1].map(c => c * 34 * lamp);
  const direct = sun.map((v, k) => v + bulb[k]), soft = sky.map((v, k) => v + room[k]);
  // White balance: an open patch of table is exactly the page's own colour, so the picture has no edge
  const total = direct.map((v, k) => v + soft[k]);
  return { sun: { dir: lamp > 0 ? unit(LAMP.dir) : [s.sE, s.sN, Math.max(s.sU, 0.012)], spread: lamp > 0 ? LAMP.spread : 0.006 }, sunColor: direct.map((v, k) => v / total[k]), skyColor: soft.map((v, k) => v / total[k]), alt: s.alt, lamp };
}
const unit = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
function paper() {
  const bg = css('--bg'), night = dark.matches && document.documentElement.dataset.theme !== 'light' || document.documentElement.dataset.theme === 'dark';
  // On a dark page the lamp-lit middle of the table is a lighter grey, so shadows have something to fall on
  return night ? { paper: bg, gain: 0.64, table: [0.06, 0.058, 0.054].map(v => v / 0.64), rim: bg.map(v => v / 0.64), ink: css('--fg') } : { paper: bg, gain: 1, table: bg, rim: bg, ink: css('--fg').map(v => Math.max(v, 0.006)) };
}

/* ---------- The table ---------- */
const light = new Light(canvas, pages, scene.atlas);
pages.forEach(p => p.close?.());
let layout, spot, parts, items, colors = paper(), view, scale;
function build(name) {
  layout = LAYOUTS[name];
  spot = Object.fromEntries(Object.entries(layout.at).map(([slug, [x, y]]) => [slug, [x + PIECES[slug].size[0] / 2, y + PIECES[slug].size[1] / 2]]));
  const M = new Mesh(scene.atlas), env = {
    Cam, lat: PLACE.lat, dst: today.dst,
    // Solar Canticle's score runs on the sun's own mean time, not the zone's
    sunClock: m => ((m + (PLACE.lon - today.mer) * 4) % 1440 + 1440) % 1440, sunHeight: m => Solar.solarPos(PLACE.lat, PLACE.lon, PLACE.lon, today.doy, m).alt,
    // How far the planisphere's disc is turned: sidereal time, with the leap-year date ring from night-sky/sky.js
    starTurn: m => Math.PI + (280.46061837 + 360.98564736629 * (today.leap / 864e5 + 2440587.5 - 2451545) + (m / 60 - today.mer / 15) * 15 + PLACE.lon) % 360 * RAD,
  };
  items = {}; parts = [];
  const add = (id, base, make) => {
    const from = M.parts.length; make(); M.end();
    const own = M.parts.slice(from).map(p => ({ ...p, matrix: null }));
    items[id] = { base, parts: own, lift: 0, goal: 0 }; parts.push(...own);
  };
  add('table', move(0, 0, 0), () => { M.part(); const W = layout.w, D = layout.d; M.quad([[-W, 2 * D, 0], [2 * W, 2 * D, 0], [2 * W, -D, 0], [-W, -D, 0]], [1, 1, 1], null, 5); });
  add('title', move(0, 0, 0), () => { M.part(); buildTitle(M, scene, layout.title, 24); });
  for (const [slug, [x, y]] of Object.entries(spot)) add(slug, move(x, y, 0), () => PIECES[slug].build(M, scene, env));
  pose();
  light.setScene(M.v, M.i, parts, [0, 0, 0, layout.w, layout.d, 135]);
}

// What each moving part should do right now
const play = { crank: 0.12, slide: 0, flick: 7 };
function pose() {
  const state = { ...play, mins: shown, light: lighting(shown).sun.dir };
  for (const it of Object.values(items)) {
    const at = it.lift ? mul(it.base, move(0, 0, it.lift)) : it.base;
    for (const p of it.parts) p.matrix = p.pose ? mul(at, p.pose(state)) : new Float32Array(at);
  }
}

/* ---------- Camera: looks north and down, framed so the layout fills the canvas ---------- */
const toEye = (x, y, z) => { const Y = y - layout.d / 2; return [x - layout.w / 2, Y * Math.sin(TILT) + z * Math.cos(TILT), FAR - (z * Math.sin(TILT) - Y * Math.cos(TILT))]; };
function frame() {
  const W = canvas.clientWidth, H = canvas.clientHeight, pad = Math.max(12, W * 0.012);
  const corners = [0, layout.w].flatMap(x => [0, layout.d].flatMap(y => [0, y ? 40 : 0].map(z => toEye(x, y, z)))).map(([x, y, z]) => [x / z, y / z]);
  const [x0, x1] = [Math.min(...corners.map(c => c[0])), Math.max(...corners.map(c => c[0]))], [y0, y1] = [Math.min(...corners.map(c => c[1])), Math.max(...corners.map(c => c[1]))];
  const F = Math.min((W - 2 * pad) / (x1 - x0), (H - 2 * pad) / (y1 - y0)), cx = W / 2 - F * (x0 + x1) / 2, cy = H / 2 + F * (y0 + y1) / 2;
  scale = { F, cx, cy, W, H };
  const s = Math.sin(TILT), c = Math.cos(TILT), sx = 2 * F / W, sy = 2 * F / H, ox = 2 * cx / W - 1, oy = 1 - 2 * cy / H;
  // Rows of eye = [x − w/2, y·s + z·c, …], written out column by column
  const X = [1, 0, 0, -layout.w / 2], Y = [0, s, c, -layout.d / 2 * s], Z = [0, c, -s, FAR - layout.d / 2 * c], n = FAR - 1600, f = FAR + 1600, A = (f + n) / (f - n), B = -2 * f * n / (f - n);
  view = new Float32Array(16);
  for (let k = 0; k < 4; k++) { view[k * 4] = sx * X[k] + ox * Z[k]; view[k * 4 + 1] = sy * Y[k] + oy * Z[k]; view[k * 4 + 2] = A * Z[k] + (k === 3 ? B : 0); view[k * 4 + 3] = Z[k]; }
}
const project = (x, y, z) => { const e = toEye(x, y, z); return [scale.cx + scale.F * e[0] / e[2], scale.cy - scale.F * e[1] / e[2]]; };
function bounds(slug, grow = 0) { // an object's rectangle on screen, in CSS pixels
  const [X, Y] = spot[slug], [w, d, h] = PIECES[slug].size;
  const q = [-1, 1].flatMap(a => [-1, 1].flatMap(b => [0, h + grow].map(z => project(X + a * w / 2, Y + b * d / 2, z))));
  const x = Math.min(...q.map(p => p[0])), y = Math.min(...q.map(p => p[1]));
  return [x, y, Math.max(...q.map(p => p[0])) - x, Math.max(...q.map(p => p[1])) - y];
}

/* ---------- Links over the objects ---------- */
// Names and addresses come from the list below, so the table can never disagree with it
const links = new Map();
for (const a of document.querySelectorAll('ol a[href]')) {
  const slug = a.getAttribute('href').split('/')[0];
  if (!PIECES[slug]) continue;
  const link = document.createElement('a'), tag = document.createElement('span');
  link.href = a.getAttribute('href'); link.dataset.slug = slug;
  tag.append(Object.assign(document.createElement('b'), { textContent: a.querySelector('.no').textContent }), ` ${a.querySelector('.name').textContent}`);
  link.append(tag); links.set(slug, link);
}
function place() {
  // Front to back is bottom to top: later links sit over earlier ones, as nearer things hide farther ones
  const order = Object.entries(layout.at).filter(([s]) => links.has(s)).sort((a, b) => b[1][1] - a[1][1]);
  for (const [slug] of order) {
    const [x, y, w, h] = bounds(slug), link = links.get(slug), grow = Math.max(0, 44 - w) / 2, tall = Math.max(0, 44 - h) / 2;
    link.style.cssText = `left:${(x - grow).toFixed(1)}px;top:${(y - tall).toFixed(1)}px;width:${(w + 2 * grow).toFixed(1)}px;height:${(h + 2 * tall).toFixed(1)}px`;
    link.classList.toggle('end', x + w / 2 > scale.W * 0.72); link.classList.toggle('start', x + w / 2 < scale.W * 0.28);
  }
  const have = [...nav.children], want = order.map(([s]) => links.get(s));
  if (want.some((l, k) => have[k] !== l)) nav.replaceChildren(...want);
  stop(want.find(l => l.tabIndex === 0) || want[0]);
}

// One Tab stop for the whole table; arrow keys go to the nearest piece that way
const stop = to => { for (const l of links.values()) l.tabIndex = l === to ? 0 : -1; };
nav.addEventListener('keydown', e => {
  const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], from = e.target.closest('a');
  if (!dir || !from || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault(); e.stopPropagation();
  const mid = l => [l.offsetLeft + l.offsetWidth / 2, l.offsetTop + l.offsetHeight / 2], [x, y] = mid(from);
  let best = null, least = Infinity;
  for (const l of links.values()) {
    const [u, v] = mid(l), along = (u - x) * dir[0] + (v - y) * dir[1], off = Math.abs((u - x) * dir[1]) + Math.abs((v - y) * dir[0]);
    if (l !== from && along > 8 && along + 2.2 * off < least) { least = along + 2.2 * off; best = l; }
  }
  if (best) { stop(best); best.focus({ preventScroll: false }); }
});

/* ---------- Drawing only when something changes ---------- */
let raf = 0, seen = true, tail = { sun: 0, all: 0, region: null }, active = null, last = 0, drag = 0, dpr = Math.min(devicePixelRatio || 1, 2), slow = 0;
const wake = () => { if (!raf && seen && !document.hidden) { last = 0; raf = requestAnimationFrame(tick); } };
function regionOf(slug) { // the object, its hover height, and room for its shadow
  const [x, y, w, h] = bounds(slug, 24), r = canvas.width / scale.W, m = 90 + w * 0.3, x0 = Math.max(0, Math.floor((x - m) * r)), y0 = Math.max(0, Math.floor((scale.H - y - h - m) * r));
  return [x0, y0, Math.min(canvas.width, Math.ceil((x + w + m) * r)) - x0, Math.min(canvas.height, Math.ceil((scale.H - y + m) * r)) - y0];
}
// Round everything that turns with the clock, overlaps merged
function clockwork() {
  const out = [];
  for (let r of Object.keys(spot).filter(s => PIECES[s].clock).map(regionOf)) {
    for (let k; (k = out.findIndex(o => o[0] < r[0] + r[2] && r[0] < o[0] + o[2] && o[1] < r[1] + r[3] && r[1] < o[1] + o[3])) >= 0;) r = join(r, out.splice(k, 1)[0]);
    out.push(r);
  }
  return out;
}
function tick(t) {
  raf = 0;
  const dt = last ? Math.min(t - last, 60) : 16;
  // Phones that cannot keep up get fewer pixels rather than fewer frames
  slow = last && t - last > 70 ? slow + 1 : Math.max(0, slow - 1);
  if (slow > 12 && dpr > 1) { slow = 0; dpr = Math.max(1, dpr * 0.75); fit(); return; }
  last = t;
  let sun = 'hold', sky = 'hold', region = null, patches = null, moving = false;
  if (Math.abs(shown - mins) > 0.01) {
    const step = (mins - shown) * (1 - Math.exp(-dt / drag)); shown = !drag || Math.abs(mins - shown) < 0.4 ? mins : shown + step;
    if (!drag) { light.sunN = 0; if (light.patches) light.skyN = 0; }
    sun = 'move'; patches = clockwork(); moving = true; tail.sun = 12;
  } else if (tail.sun) { sun = 'move'; patches = clockwork(); tail.sun--; }
  for (const [slug, it] of Object.entries(items)) {
    if (Math.abs(it.goal - it.lift) < 0.02 && !(slug === active && !calm.matches && PLAY[slug])) { it.lift = it.goal; continue; }
    it.lift = calm.matches ? it.goal : it.lift + (it.goal - it.lift) * (1 - Math.exp(-dt / 70));
    if (slug === active) PLAY[slug]?.(dt);
    if (slug === 'title') { sky = sun = 'move'; moving = true; continue; }
    const r = regionOf(slug); region = region ? join(region, r) : r; sky = sun = 'move'; moving = true;
    tail.all = 14; tail.region = region;
  }
  // A few more short averages after things stop, so nothing of the old picture lingers
  if (!region && tail.all) { tail.all--; sky = sun = 'move'; region = tail.region; }
  pose();
  light.render({ view, ...lighting(shown), ...colors }, { sky, sun, region, patches });
  if (moving || tail.sun || tail.all || !light.settled) raf = requestAnimationFrame(tick);
}
const join = (a, b) => { const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]); return [x, y, Math.max(a[0] + a[2], b[0] + b[2]) - x, Math.max(a[1] + a[3], b[1] + b[3]) - y]; };
// Pieces with moving parts run while they are picked up
const PLAY = { 'paper-automaton': dt => { play.crank += dt / 2600; }, 'scanimation': dt => { play.slide = (play.slide + dt * 0.0035) % 8.4; }, 'flipbook': dt => { riffle += dt; const t = riffle % 3600; play.flick = t < 2800 ? t / 2800 * 23 : 23 * (1 - (t - 2800) / 800); } };
let riffle = 850; // where in the flick the book lies open

function fit() {
  const name = root.clientWidth < 700 ? 'tall' : 'wide';
  if (layout !== LAYOUTS[name]) build(name);
  const [w, h] = [Math.round(canvas.clientWidth * dpr), Math.round(canvas.clientHeight * dpr)], cleared = light.w !== w || light.h !== h;
  if (!w || !h) return;
  light.resize(w, h); frame(); place();
  if (cleared && seen) { cancelAnimationFrame(raf); last = 0; tick(performance.now()); } else wake(); // a resized canvas is blank until it is drawn
}

/* ---------- Controls ---------- */
function speak() {
  const s = sunAt(mins), t = Solar.sunTimes(PLACE.lat, PLACE.lon, today.mer, today.doy), alt = Math.round(s.alt), time = hhmm(mins);
  const sky = s.alt > -0.83 ? `The sun is ${Math.max(alt, 0)}° up and sets at ${hhmm(t.set)}.` : `The sun is down until ${hhmm(t.rise)}, so the lamp is on.`;
  slider.setAttribute('aria-valuetext', `${time}, ${s.alt > -0.83 ? `sun ${Math.max(alt, 0)}° up` : 'sun down, lamp on'}`);
  says.replaceChildren(Object.assign(document.createElement('b'), { textContent: `${PLACE.name} ${time}` }), ` ${sky}${Math.abs(s.az - 180) < 6 && s.alt > 8 && s.alt < 42 ? ' Look at the bricks: they are casting a cat.' : s.alt > 3 ? ' Check it against the paper sundial.' : ''}`);
  now.disabled = live;
}
function setTime(m, isLive, glide) { mins = m; live = isLive; drag = calm.matches ? 0 : glide; slider.value = Math.round(m); speak(); wake(); }
slider.addEventListener('input', () => setTime(+slider.value, false, 60));
now.addEventListener('click', () => { today = clock(); setTime(today.mins, true, 420); });
setInterval(() => { if (!live) return; const t = clock(); if (t.mins === mins) return; const rebuild = t.dst !== today.dst || t.doy !== today.doy; today = t; if (rebuild) { build(layout === LAYOUTS.tall ? 'tall' : 'wide'); } setTime(t.mins, true, 200); }, 5000);

function pick(slug) {
  if (slug === active) return;
  if (active) items[active].goal = 0;
  active = slug;
  if (slug) items[slug].goal = 16;
  wake();
}
const slugOf = e => e.target.closest('a')?.dataset.slug || null;
nav.addEventListener('pointerover', e => { if (e.pointerType === 'mouse') pick(slugOf(e)); });
nav.addEventListener('pointerleave', () => pick(nav.contains(document.activeElement) && document.activeElement.matches(':focus-visible') ? document.activeElement.dataset.slug : null));
nav.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) pick(slugOf(e)); });
nav.addEventListener('focusout', () => pick(null));

/* ---------- Start, pause, recover ---------- */
const recolor = () => { colors = paper(); light.restart(); wake(); };
dark.addEventListener('change', recolor);
new MutationObserver(recolor).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
root.addEventListener('contentvisibilityautostatechange', e => { seen = !e.skipped; wake(); });
if (!('contentVisibility' in document.documentElement.style)) new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); }, { rootMargin: '200px' }).observe(root);
document.addEventListener('visibilitychange', wake);
new ResizeObserver(fit).observe(canvas);
canvas.addEventListener('webglcontextlost', () => { document.documentElement.classList.remove('has-table', 'table-ready'); });

slider.value = mins; speak(); fit();
if (!calm.matches) { // the title rises out of the page as the sun comes round to now
  const t = Solar.sunTimes(PLACE.lat, PLACE.lon, today.mer, today.doy);
  if (mins > t.rise && mins < t.set + 40) { shown = Math.max(t.rise + 25, mins - 200); drag = 520; }
}
document.documentElement.classList.add('table-ready');

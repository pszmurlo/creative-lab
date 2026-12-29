import * as L from './letter.mjs';
import { boxSheet, frontSheet } from './sheets.mjs';
import { drawFlat, Face, Scene } from './scene.mjs';

const $ = id => document.getElementById(id), DAY = 86400000, KEY = 'sun-letter', Bench = window.LabBench, PLACES = Bench.PLACES;
const calm = matchMedia('(prefers-reduced-motion: reduce)'), pad2 = n => String(n).padStart(2, '0');
const WINDS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'], wind = a => WINDS[Math.round(a / 45) % 8];

/* ---------- State: what the visitor chose, kept in this browser ---------- */
const nextYear = (month, day) => { const now = new Date(), y = now.getFullYear(); return new Date(y, month - 1, day) > now ? y : y + 1; };
const home = Bench.get(), DEFAULT = { mode: 'text', text: 'Hello again', strokes: [], date: `${nextYear(4, 12)}-04-12`, time: '15:00', place: home.place, lat: home.lat, lon: home.lon, tz: home.tz, facing: home.lat < 0 ? 325 : 215, front: 'film', paper: 'a4' };
function restore() {
  let s; try { s = JSON.parse(localStorage.getItem(KEY)); } catch { } if (!s || typeof s !== 'object') return { ...DEFAULT };
  const ok = {
    mode: v => ['text', 'draw'].includes(v), text: v => typeof v === 'string' && v.length <= 60, date: v => /^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v)), time: v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v),
    strokes: v => Array.isArray(v) && v.length < 400 && v.every(l => Array.isArray(l) && l.length && l.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))),
    facing: v => Number.isFinite(v) && v >= 0 && v < 360, front: v => v in L.FRONTS, paper: v => v in L.PAPERS,
  };
  const out = { ...DEFAULT }; for (const k in ok) if (ok[k](s[k])) out[k] = s[k];
  if (typeof s.place === 'string' && Math.abs(s.lat) <= 66 && Math.abs(s.lon) <= 180 && Bench.validTz(s.tz)) Object.assign(out, { place: s.place.slice(0, 60), lat: s.lat, lon: s.lon, tz: s.tz });
  return out;
}
const state = restore();
let saving = 0; const save = () => { clearTimeout(saving); saving = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { } }, 300); };

/* ---------- Time and sun ---------- */
const split = () => { const [year, month, day] = state.date.split('-').map(Number), [hour, minute] = state.time.split(':').map(Number); return { year, month, day, hour, minute }; };
const instant = parts => Bench.zonedToInstant(parts, state.tz);
const clockOf = ms => Bench.zonedParts(Math.round(ms), state.tz); // Temporal takes whole milliseconds only
const sun = ms => L.sunAt(ms, state.lat, state.lon), slopeAt = ms => L.slope(sun(ms), state.facing);
const fmt = (ms, o) => new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, ...o }).format(ms);
const dayName = ms => fmt(ms, { day: 'numeric', month: 'long' }), shortDay = ms => fmt(ms, { day: 'numeric', month: 'short' }), hm = ms => fmt(ms, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

let letter = null, respond = null, runs = [], view = 0, yearStart = 0, yearDays = 365;
const miss = ms => { const s = slopeAt(ms); return s ? Math.hypot(s[0] * L.GAP - letter.shift[0], s[1] * L.GAP - letter.shift[1]) : Infinity; };

/* ---------- The scene ---------- */
const canvas = $('view'), face = new Face(matchMedia('(max-width: 860px)').matches ? 5 : 7); let scene = null, flat = false;
try { scene = new Scene(canvas); } catch (e) { flat = true; canvas.removeAttribute('tabindex'); canvas.style.cursor = 'default'; }
canvas.addEventListener('webglcontextlost', e => e.preventDefault());
canvas.addEventListener('webglcontextrestored', () => { scene = new Scene(canvas); paint(); });
let frame = 0, settle = 0;
function paint(moving = false) { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => render(moving)); }
function render(moving) {
  const box = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, moving ? 1.5 : 2), w = Math.round(box.width * dpr), h = Math.round(box.height * dpr); if (!w || !h) return;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  if (!face.letter) return;
  const s = sun(view); face.draw(letter ? L.slope(s, state.facing) : null);
  if (scene) scene.draw(face, s, state.facing, !moving); else drawFlat(canvas, face, s);
  clearTimeout(settle); if (moving) settle = setTimeout(() => paint(), 160);
}
new ResizeObserver(() => { paint(); drawMap(); }).observe(canvas);

let said = '';
function look(ms, { moving = false } = {}) { // show the window at this moment
  view = ms; const p = clockOf(ms), s = sun(ms), q = L.slope(s, state.facing), open = letter ? L.openness(letter, respond, q) : 0;
  $('minute').value = Math.round(p.mins); $('minute').setAttribute('aria-valuetext', hm(ms)); $('day').value = Math.floor((ms - yearStart) / DAY) + 1; $('day').setAttribute('aria-valuetext', dayName(ms));
  $('clock').textContent = `${dayName(ms)}, ${hm(ms)}`;
  const word = !letter ? 'no letter yet' : open >= 0.9 ? 'open' : open >= L.HALF ? 'opening' : !q ? (s.alt <= 0 ? 'the sun is down' : 'the sun is behind the wall') : 'closed';
  $('state').textContent = word;
  const what = letter && open >= L.HALF ? `Sunlight spells ${state.mode === 'draw' ? 'your drawing' : `“${state.text.trim()}”`} on the paper.` : q ? 'Stray dots of light, nothing to read.' : 'The paper is dark.';
  if (what !== said) { said = what; canvas.setAttribute('aria-label', `The letter in its window. ${what}`); }
  paint(moving); drawCross();
}

let playing = 0;
function stop() { cancelAnimationFrame(playing); playing = 0; $('play').textContent = 'Play the day'; }
function run(from, to, ms) { // the sun moves, slowest where the letter opens
  stop(); $('play').textContent = 'Pause'; const t0 = performance.now();
  // Time spent on each minute follows how close it is to the opening, so the moment isn't over in a blink
  const n = 400, at = [0]; for (let k = 1; k <= n; k++) { const e = letter ? miss(from + (to - from) * k / n) : Infinity; at.push(at[k - 1] + 1 + 26 * Math.exp(-e * e / 5)); }
  const tick = now => {
    const goal = Math.min(1, (now - t0) / ms) * at[n]; let lo = 0, hi = n; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (at[m] <= goal) lo = m; else hi = m; }
    look(from + (to - from) * (lo + (goal - at[lo]) / (at[hi] - at[lo] || 1)) / n, { moving: true });
    if (now - t0 >= ms) { stop(); paint(); } else playing = requestAnimationFrame(tick);
  };
  playing = requestAnimationFrame(tick);
}
const midnight = ms => { const p = clockOf(ms); return instant({ year: p.year, month: p.month, day: p.day }); };
$('play').onclick = () => {
  if (playing) { stop(); paint(); return; }
  const start = midnight(view); let a = start + 6 * 3600000, b = start + 20 * 3600000; // the sun's time on this window
  const on = []; for (let m = 0; m < 1440; m += 5) if (slopeAt(start + m * 60000)) on.push(m); if (on.length) { a = start + (on[0] - 10) * 60000; b = start + (on.at(-1) + 10) * 60000; }
  run(a, b, 14000);
};
$('jump').onclick = () => { stop(); if (letter) calm.matches ? look(best()) : run(best() - 40 * 60000, best(), 3500); };
const best = () => instant(split());
$('minute').oninput = e => { stop(); look(midnight(view) + e.target.value * 60000, { moving: true }); };
$('day').oninput = e => { stop(); const p = clockOf(view), d = new Date(yearStart + (e.target.value - 0.5) * DAY); look(instant({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: p.hour, minute: p.minute }), { moving: true }); };

let drag = null;
canvas.addEventListener('pointerdown', e => { if (scene && e.button === 0) { drag = [e.clientX, e.clientY, scene.turn, scene.tilt]; canvas.setPointerCapture(e.pointerId); } });
canvas.addEventListener('pointermove', e => { if (!drag) return; turn(drag[2] - (e.clientX - drag[0]) * 0.004, e.pointerType === 'mouse' ? drag[3] + (e.clientY - drag[1]) * 0.003 : drag[3]); });
for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, () => { drag = null; });
canvas.addEventListener('keydown', e => { const d = { ArrowLeft: [0.06, 0], ArrowRight: [-0.06, 0], ArrowUp: [0, 0.04], ArrowDown: [0, -0.04] }[e.key]; if (d && scene) { e.preventDefault(); turn(scene.turn + d[0], scene.tilt + d[1]); } });
const turn = (a, b) => { scene.turn = Math.max(-0.85, Math.min(0.85, a)); scene.tilt = Math.max(0.02, Math.min(0.5, b)); paint(true); };

/* ---------- The year ---------- */
const map = $('map'), base = document.createElement('canvas');
function drawMap() { // one pixel column a day, one row every 6 minutes of the wall clock
  if (!yearStart) return;
  base.width = yearDays; base.height = 240; const g = base.getContext('2d'), img = g.createImageData(yearDays, 240);
  for (let d = 0; d < yearDays; d++) {
    const noon = yearStart + (d + 0.5) * DAY, day = new Date(noon), start = instant({ year: day.getUTCFullYear(), month: day.getUTCMonth() + 1, day: day.getUTCDate() });
    for (let k = 0; k < 240; k++) {
      const t = start + (k + 0.5) * 360000, s = sun(t), q = L.slope(s, state.facing), up = s.alt > 0, i = (k * yearDays + d) * 4;
      const v = q ? Math.min(1, 0.35 + Math.sin(s.alt * Math.PI / 180) * 0.75) : 0;
      img.data.set(q ? [90 + 150 * v, 44 + 118 * v, 26 + 40 * v, 255] : up ? [54, 52, 66, 255] : [21, 19, 28, 255], i);
    }
  }
  g.putImageData(img, 0, 0); drawCross();
}
function drawCross() {
  const w = Math.round(map.clientWidth * Math.min(2, devicePixelRatio || 1)), h = Math.round(map.clientHeight * Math.min(2, devicePixelRatio || 1)); if (!w || !base.width) return;
  if (map.width !== w || map.height !== h) { map.width = w; map.height = h; }
  const g = map.getContext('2d'), k = w / map.clientWidth; g.imageSmoothingEnabled = true; g.drawImage(base, 0, 0, w, h);
  const X = ms => (ms - yearStart) / DAY / yearDays * w, Y = ms => clockOf(ms).mins / 1440 * h;
  for (const r of runs) {
    const x0 = X(r.first.when), x1 = X(r.last.when), y = Y(r.best.when), pad = 8 * k;
    g.strokeStyle = '#fff'; g.lineWidth = 2 * k; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, Y(r.first.when)); g.lineTo(X(r.best.when), y); g.lineTo(x1, Y(r.last.when)); g.stroke();
    g.lineWidth = 1.5 * k; g.beginPath(); g.roundRect(x0 - pad, y - pad - 3 * k, x1 - x0 + 2 * pad, 2 * pad + 6 * k, pad); g.stroke();
  }
  const x = X(view), y = Y(view); g.lineWidth = k; g.strokeStyle = '#ffffff70'; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); g.fillStyle = '#ff3b1f'; g.beginPath(); g.arc(x, y, 4 * k, 0, 7); g.fill();
}
const pick = e => { const r = map.getBoundingClientRect(), d = Math.max(0, Math.min(yearDays - 1, Math.floor((e.clientX - r.left) / r.width * yearDays))), m = Math.max(0, Math.min(1439, Math.round((e.clientY - r.top) / r.height * 1440))), day = new Date(yearStart + (d + 0.5) * DAY); stop(); look(instant({ year: day.getUTCFullYear(), month: day.getUTCMonth() + 1, day: day.getUTCDate(), hour: m / 60 | 0, minute: m % 60 }), { moving: true }); };
let picking = false;
map.addEventListener('pointerdown', e => { if (e.button === 0) { picking = true; map.setPointerCapture(e.pointerId); pick(e); } });
map.addEventListener('pointermove', e => { if (picking) pick(e); });
for (const n of ['pointerup', 'pointercancel']) map.addEventListener(n, () => { picking = false; });

/* ---------- Making the letter ---------- */
let sheets = null, making = 0;
function change({ show = true, soon = false } = {}) { clearTimeout(making); if (soon) making = setTimeout(() => make(show), 160); else make(show); save(); }
function make(show) {
  stop(); fields();
  const parts = split(), t = instant(parts); yearStart = Date.UTC(parts.year, 0, 1); yearDays = (Date.UTC(parts.year + 1, 0, 1) - yearStart) / DAY; $('day').max = yearDays;
  const s = L.slope(sun(t), state.facing), fits = L.reachable(state.paper, s), empty = state.mode === 'text' ? !state.text.trim() : !state.strokes.length;
  $('shut').hidden = fits; if (!fits) explain(t, s);
  letter = null; runs = []; sheets = null; status('');
  if (fits && !empty) {
    letter = L.makeLetter({ message: state.mode === 'text' ? { text: state.text } : { strokes: state.strokes }, sunSlope: s, paper: state.paper, front: state.front });
    if (!letter.count) letter = null;
  }
  if (letter) {
    respond = L.response(letter); face.set(letter); sheets = [boxSheet(letter), frontSheet(letter)];
    const zone = clockOf(yearStart + 12 * 3600000).offset; runs = L.openings(yearStart - zone * 60000, yearDays, t => respond(miss(t)), miss);
    if (letter.missing.length) status(`No dots for ${letter.missing.join(' ')} yet, so it is left out.`, 'warn');
    else if (letter.small) status('Too long to read well. Shorten it, or break it into lines.', 'warn');
  } else if (empty) { status(state.mode === 'text' ? 'Write something for the sun to read.' : 'Draw something: a few strokes are enough.'); }
  else if (fits) status('None of these characters has dots yet.', 'warn');
  if (!letter) { const b = L.base(state.paper); face.set({ W: b.W, H: b.H, front: [], back: [], hole: 1, window: 1, shift: [0, 0] }); }
  $('print').disabled = $('jump').disabled = !letter; preview(); facts(t); drawMap(); if (show || !view) look(letter ? best() : t); else look(view);
}
const status = (text, kind = '') => { if ($('status').textContent !== text) $('status').textContent = text; $('status').className = `status ${kind}`; };

function explain(t, s) { // why no light can open it then, and the nearest time that day when it could
  const start = midnight(t), when = hm(t), day = dayName(t), good = []; for (let m = 0; m < 1440; m += 5) if (L.reachable(state.paper, slopeAt(start + m * 60000))) good.push(start + m * 60000);
  const down = sun(t).alt <= 0, why = down ? `At ${when} on ${day} the sun is down.` : !s ? `At ${when} on ${day} the sun is behind this wall.` : `At ${when} on ${day} the sun strikes this window at too steep an angle.`;
  const near = good.reduce((a, b) => Math.abs(b - t) < Math.abs(a - t) ? b : a, Infinity);
  $('shutWhy').textContent = good.length ? `${why} A letter here can open between ${hm(good[0])} and ${hm(good.at(-1))}.` : `${why} It never shines in well enough that day: choose another date or window.`;
  $('shutFix').hidden = !good.length; if (good.length) { $('shutFix').textContent = `Open it at ${hm(near)}`; $('shutFix').onclick = () => { state.time = hm(near); change(); $('time').focus(); }; }
}
const between = (a, b) => a === b || shortDay(a) === shortDay(b) ? shortDay(a) : fmt(a, { month: 'short' }) === fmt(b, { month: 'short' }) ? `${fmt(a, { day: 'numeric' })}–${shortDay(b)}` : `${shortDay(a)} – ${shortDay(b)}`;
const span = r => between(r.first.when, r.last.when);
function facts(t) {
  const box = $('facts'); box.hidden = !runs.length; $('slack').textContent = ''; map.setAttribute('aria-label', 'The year at this window'); if (!runs.length) return;
  const mine = runs.find(r => t >= r.first.when - DAY && t <= r.last.when + DAY) || runs[0], wrap = runs.length > 1 && runs[0].first.d === 0 && runs.at(-1).last.d === yearDays - 1; // one opening across New Year
  const others = runs.filter(r => r !== mine && !(wrap && [runs[0], runs.at(-1)].includes(mine) && [runs[0], runs.at(-1)].includes(r)));
  const on = mine.best, near = Math.abs(on.when - t) < 12 * 3600000 ? on.minutes : Array.from({ length: 120 }, (_, k) => respond(miss(t + (k - 60) * 60000)) >= L.HALF).filter(Boolean).length;
  let lit = 0; for (let d = 0; d < yearDays; d++) for (let m = 5; m < 1440; m += 10) if (slopeAt(yearStart + d * DAY + m * 60000)) lit += 10;
  const total = runs.reduce((a, r) => a + r.minutes, 0), dates = wrap && [runs[0], runs.at(-1)].includes(mine) ? between(runs.at(-1).first.when, runs[0].last.when) : span(mine);
  const list = [[`${near} min`, `open on ${dayName(t)}, around ${hm(best())}`], [dates, 'the days it opens, brightest in the middle']];
  if (others.length) list.push([others.map(span).join(', '), `and again, around ${hm(others[0].best.when)}, when the sun comes back to the same place`]); else list.push(['Once a year', 'the sun doesn’t stand in this place on any other date']);
  list.push([`${(total / 60).toFixed(1)} h`, `open in a whole year, out of ${Math.round(lit / 60).toLocaleString('en-GB')} h of sun on this window`]);
  box.replaceChildren(...list.map(([a, b]) => { const d = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd'); dd.textContent = a; dt.textContent = b; d.append(dt, dd); return d; }));
  map.setAttribute('aria-label', `The year at this window. The letter opens ${dates}${others.length ? ` and ${others.map(span).join(', ')}` : ''}.`);
  // What two degrees of error in the window's direction would do that day
  const off = [-2, 2].map(e => { let v = 0, w = 0; for (let m = -90; m <= 90; m++) { const q = L.slope(sun(t + m * 60000), state.facing + e), o = q ? L.openness(letter, respond, q) : 0; if (o > v) { v = o; w = m; } } return [v, Math.abs(w)]; }), late = Math.max(...off.map(o => o[1]));
  $('slack').textContent = Math.min(...off.map(o => o[0])) >= L.HALF ? `Two degrees out, and it opens up to ${late} minutes early or late.` : 'At this hour it needs care: two degrees out, and it opens on other days instead.';
}
function preview() { $('preview').replaceChildren(...(sheets || []).map((s, k) => { const d = document.createElement('div'); d.className = 'frame'; d.innerHTML = s; const v = d.firstChild; v.removeAttribute('width'); v.removeAttribute('height'); v.setAttribute('role', 'img'); v.querySelector('title').textContent = k ? 'The front sheet: scattered dots' : 'The box, unfolded, with scattered dots on its base'; return d; })); }

/* ---------- Controls ---------- */
function fields() {
  $('text').value !== state.text && ($('text').value = state.text); $('date').value !== state.date && ($('date').value = state.date); $('time').value !== state.time && ($('time').value = state.time);
  for (const g of ['mode', 'front', 'paper']) for (const b of $(g).children) b.setAttribute('aria-pressed', b.dataset.v === state[g]);
  $('textBox').hidden = state.mode !== 'text'; $('drawBox').hidden = state.mode !== 'draw';
  const k = PLACES.findIndex(p => Math.abs(p.lat - state.lat) < 0.01 && Math.abs(p.lon - state.lon) < 0.01); $('place').value = k >= 0 && !$('place').dataset.custom ? k : 'custom'; $('coords').hidden = $('place').value !== 'custom';
  if (document.activeElement !== $('lat')) $('lat').value = +state.lat.toFixed(4); if (document.activeElement !== $('lon')) $('lon').value = +state.lon.toFixed(4);
  $('facing').value = state.facing; $('facingVal').textContent = `${wind(state.facing)}, ${Math.round(state.facing)}° from north`; $('facing').setAttribute('aria-valuetext', $('facingVal').textContent);
  $('how').textContent = state.front === 'film' ? 'the second on clear film for your printer. Black ink, best quality.' : 'the second on thick card. Prick every circle with a needle or an awl.';
  $('pageSize').textContent = `@media print { @page { size: ${state.paper === 'a4' ? 'A4' : 'letter'} landscape; margin: 0; } }`;
  if (state.mode === 'draw') drawPad();
}
$('text').oninput = e => { state.text = e.target.value; change({ soon: true }); };
$('date').onchange = e => { if (e.target.value && +e.target.value.slice(0, 4) >= 1950 && +e.target.value.slice(0, 4) <= 2150) { state.date = e.target.value; change(); } };
$('time').onchange = e => { if (e.target.value) { state.time = e.target.value.slice(0, 5); change(); } };
for (const g of ['mode', 'front', 'paper']) $(g).addEventListener('click', e => { const b = e.target.closest('button'); if (b && state[g] !== b.dataset.v) { state[g] = b.dataset.v; change(); } });
$('facing').oninput = e => { state.facing = +e.target.value; $('facingVal').textContent = `${wind(state.facing)}, ${state.facing}° from north`; change({ soon: true }); };
$('place').append(...PLACES.map((p, k) => new Option(p.place, k)), new Option('Where I am now', 'here'), new Option('Coordinates…', 'custom'));
$('place').onchange = e => {
  const v = e.target.value; delete e.target.dataset.custom;
  if (v === 'custom') { e.target.dataset.custom = 1; $('coords').hidden = false; $('lat').focus(); return; }
  if (v !== 'here') { const { place, lat, lon, tz } = PLACES[v]; Object.assign(state, { place, lat, lon, tz }); change(); return; }
  if (!navigator.geolocation) { fields(); status('This browser can’t say where you are. Type the coordinates instead.', 'err'); return; }
  status('Asking where you are…');
  navigator.geolocation.getCurrentPosition(({ coords: c }) => { e.target.dataset.custom = 1; Object.assign(state, { place: 'Here', lat: Math.max(-66, Math.min(66, c.latitude)), lon: c.longitude, tz: Bench.browserTz() || Bench.longitudeZone(c.longitude) }); change(); },
    () => { fields(); status('No location. Allow it for this page, or type the coordinates.', 'err'); }, { timeout: 15000, maximumAge: 600000 });
};
for (const k of ['lat', 'lon']) $(k).onchange = e => { const v = parseFloat(e.target.value), max = k === 'lat' ? 66 : 180; if (!Number.isFinite(v)) { e.target.value = state[k]; return; } state[k] = Math.max(-max, Math.min(max, v)); state.place = 'Coordinates'; state.tz = Bench.guessZone(state.lat, state.lon, state); e.target.value = state[k]; $('place').dataset.custom = 1; change(); };

/* ---------- Drawing by hand: strokes in units of the pad's width ---------- */
const pad = $('pad'); let pen = null;
function drawPad() {
  const w = pad.clientWidth; if (!w) return; const k = Math.min(2, devicePixelRatio || 1); pad.width = w * k; pad.height = w * k * 0.5;
  const g = pad.getContext('2d'); g.strokeStyle = g.fillStyle = getComputedStyle(pad).color; g.lineWidth = 3 * k; g.lineCap = g.lineJoin = 'round';
  for (const l of state.strokes) { g.beginPath(); l.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x * pad.width, y * pad.width)); if (l.length === 1) g.lineTo(l[0][0] * pad.width + 0.1, l[0][1] * pad.width); g.stroke(); }
  $('undo').disabled = $('wipe').disabled = !state.strokes.length;
}
const point = e => { const r = pad.getBoundingClientRect(), b = 2; return [(e.clientX - r.left - b) / (r.width - 2 * b), (e.clientY - r.top - b) / (r.width - 2 * b)].map((v, k) => +Math.max(0, Math.min(k ? 0.5 : 1, v)).toFixed(4)); };
pad.addEventListener('pointerdown', e => { if (e.button) return; pad.setPointerCapture(e.pointerId); pen = [point(e)]; state.strokes = [...state.strokes, pen]; drawPad(); });
pad.addEventListener('pointermove', e => { if (!pen) return; const p = point(e), q = pen.at(-1); if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.006 && pen.length < 2000) { pen.push(p); drawPad(); } });
for (const n of ['pointerup', 'pointercancel']) pad.addEventListener(n, () => { if (pen) { pen = null; change(); } });
$('undo').onclick = () => { state.strokes = state.strokes.slice(0, -1); change(); }; $('wipe').onclick = () => { state.strokes = []; change(); };

/* ---------- The window's direction from a shadow on the sill ---------- */
const finder = $('finder'), DOT = [180, 26];
const facingNow = () => { const s = sun(Date.now()); return s.alt > 2 ? { az: s.az, facing: ((s.az - $('shadow').value) % 360 + 360) % 360 } : null; };
function dial() { // the sun to the right throws the shadow to the left
  const r = +$('shadow').value, a = r * Math.PI / 180, end = R => [DOT[0] - Math.sin(a) * R, DOT[1] + Math.cos(a) * R], ticks = [];
  for (let d = -80; d <= 80; d += 5) { const b = d * Math.PI / 180, R = d % 10 ? 238 : 230; ticks.push(`M${(DOT[0] - Math.sin(b) * R).toFixed(1)} ${(DOT[1] + Math.cos(b) * R).toFixed(1)}L${(DOT[0] - Math.sin(b) * 246).toFixed(1)} ${(DOT[1] + Math.cos(b) * 246).toFixed(1)}`); }
  const [x, y] = end(250), now = facingNow();
  $('dial').innerHTML = `<path d="M34 60V14M24 25L34 13L44 25" stroke="#111" stroke-width="2.5" fill="none"/><path d="${ticks.join('')}" stroke="#777"/><path d="M${DOT[0]} ${DOT[1]}L${x.toFixed(1)} ${y.toFixed(1)}" stroke="#c2210b" stroke-width="2.5"/><circle cx="${DOT[0]}" cy="${DOT[1]}" r="9" fill="#111"/><text x="52" y="24" font-family="Space Mono, monospace" font-size="12" fill="#111">WINDOW</text>`;
  $('shadowVal').textContent = r ? `${Math.abs(r)}° to the ${r > 0 ? 'left' : 'right'}` : 'straight in'; $('shadow').setAttribute('aria-valuetext', $('shadowVal').textContent);
  $('finderSays').textContent = now ? `At ${hm(Date.now())} that means the window faces ${wind(now.facing)}, ${Math.round(now.facing)}°.` : `The sun is down in ${state.place === 'Coordinates' || state.place === 'Here' ? 'this place' : state.place} now. Come back when it shines through the window.`; $('finderUse').disabled = !now;
}
$('measure').onclick = () => { dial(); finder.showModal(); }; $('shadow').oninput = dial;
const aim = e => { const r = $('dial').getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 360 - DOT[0], y = (e.clientY - r.top) / r.width * 360 - DOT[1]; if (y > 5) { $('shadow').value = Math.round(Math.atan2(-x, y) * 360 / Math.PI) / 2; dial(); } };
let aiming = false; $('dial').addEventListener('pointerdown', e => { aiming = true; $('dial').setPointerCapture(e.pointerId); aim(e); }); $('dial').addEventListener('pointermove', e => { if (aiming) aim(e); }); for (const n of ['pointerup', 'pointercancel']) $('dial').addEventListener(n, () => { aiming = false; });
finder.addEventListener('close', () => { const now = finder.returnValue === 'use' && facingNow(); finder.returnValue = ''; if (now) { state.facing = Math.round(now.facing) % 360; change(); } });

/* ---------- Print ---------- */
const lay = () => { $('sheets').innerHTML = sheets ? sheets.join('') : '<p>No letter to print yet: write a message and choose a moment when the sun reaches the window.</p>'; };
addEventListener('beforeprint', lay); addEventListener('afterprint', () => { $('sheets').replaceChildren(); });
$('print').onclick = () => { if (sheets) { lay(); print(); } };

if (!PLACES.some(p => Math.abs(p.lat - state.lat) < 0.01 && Math.abs(p.lon - state.lon) < 0.01)) $('place').dataset.custom = 1;
make(true);
if (letter && !calm.matches) run(best() - 75 * 60000, best(), 5000); // it opens once as you arrive

'use strict';
const $ = id => document.getElementById(id);
const RAD = Math.PI / 180;
const NAMES = { 424: 'Polaris', 1713: 'Rigel', 2061: 'Betelgeuse', 2491: 'Sirius', 2943: 'Procyon', 3982: 'Regulus', 5056: 'Spica', 5340: 'Arcturus', 7001: 'Vega', 7557: 'Altair', 7924: 'Deneb', 1457: 'Aldebaran', 1708: 'Capella', 472: 'Achernar', 2326: 'Canopus', 5267: 'Hadar', 5459: 'Rigil Kentaurus', 6134: 'Antares', 8728: 'Fomalhaut' };
const fmt = x => Number(x.toFixed(3));
const pt = (r, a) => [fmt(r * Math.sin(a * RAD)), fmt(-r * Math.cos(a * RAD))];
const radius = dec => 60 * Math.sin((90 - state.sign * dec) * RAD / 2);
const text = (x, y, value, size = 2.4, extra = '') => `<text x="${fmt(x)}" y="${fmt(y)}" font-family="Space Mono,monospace" font-size="${size}" text-anchor="middle" fill="#111" ${extra}>${value}</text>`;
// Lettering on both discs stands upright when its part of the rim is at the bottom, where you read the wheel.
const label = (r, a, value, size, extra = '') => { const [x, y] = pt(r, a); return text(x, y, value, size, `dominant-baseline="central" transform="rotate(${fmt(a + 180)} ${x} ${y})" ${extra}`); };
const line = (a, b, width = .25) => `<path d="M${a.join(' ')}L${b.join(' ')}" fill="none" stroke="#111" stroke-width="${width}"/>`;
const centre = () => '<circle r="1.2" fill="white" stroke="#111" stroke-width=".25"/><path d="M-2.5 0h5M0 -2.5v5" stroke="#111" stroke-width=".2"/>';
const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const year = 2024;
const msDay = 86400000;
const date0 = Date.UTC(year, 0, 1);
// Greenwich sidereal angle at 0h UTC, in degrees. The 2024 ring is a reusable leap-year approximation.
function gmst0(ms) {
  const jd = ms / msDay + 2440587.5;
  return ((280.46061837 + 360.98564736629 * (jd - 2451545)) % 360 + 360) % 360;
}
// Constellation figures: hairlines along great circles, stopping short of each star.
// Straight chords would cut across the disc for figures around the far pole, which the chart spreads along its rim.
function figures() {
  const vec = ([ra, dec]) => [Math.cos(dec * RAD) * Math.cos(ra * 15 * RAD), Math.cos(dec * RAD) * Math.sin(ra * 15 * RAD), Math.sin(dec * RAD)];
  const put = v => pt(radius(Math.asin(Math.max(-1, Math.min(1, v[2]))) / RAD), state.sign * Math.atan2(v[1], v[0]) / RAD);
  let d = '';
  for (const [, , lines] of FIGURES) for (const l of lines) for (let i = 1; i < l.length; i++) {
    const a = vec(l[i - 1]), b = vec(l[i]), angle = Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
    if (angle < 1e-4) continue;
    const gap = Math.min(.25, .8 * RAD / angle), n = Math.max(1, Math.ceil(angle / RAD / 3));
    let last = null;
    for (let k = 0; k <= n; k++) {
      const t = gap + (1 - 2 * gap) * k / n, p = Math.sin((1 - t) * angle), q = Math.sin(t * angle), m = Math.sin(angle);
      const [x, y] = put(a.map((c, j) => (c * p + b[j] * q) / m));
      d += `${last && Math.hypot(x - last[0], y - last[1]) < 15 ? 'L' : 'M'}${x} ${y}`;
      last = [x, y];
    }
  }
  return `<path d="${d}" fill="none" stroke="#777" stroke-width=".16"/>`;
}
// Names take the first spot around their star or figure that crosses the fewest stars and other names.
function names() {
  const dots = STARS.filter(s => s[3] < 3.6).map(([, ra, dec]) => pt(radius(dec), state.sign * ra * 15));
  const taken = [[0, 0]];
  let out = '';
  const put = (value, ra, dec, size, spots, extra) => {
    const a = state.sign * ra * 15, [x, y] = pt(radius(dec), a), turn = (a + 180) * RAD, half = value.length * size * .31;
    const at = (dx, dy) => [x + dx * Math.cos(turn) - dy * Math.sin(turn), y + dx * Math.sin(turn) + dy * Math.cos(turn)];
    let best = null;
    for (const [dx, dy] of spots(half)) {
      const run = Array.from({ length: 9 }, (_, i) => at(dx + (i / 4 - 1) * half, dy));
      let cost = 0;
      for (const p of run) {
        if (Math.hypot(...p) > 58.5) cost += 4;
        for (const q of dots) if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.2) cost += 1;
        for (const q of taken) if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 2.3) cost += 3;
      }
      if (!best || cost < best.cost) best = { cost, run, dx, dy };
      if (!cost) break;
    }
    taken.push(...best.run);
    const [tx, ty] = at(best.dx, best.dy);
    out += text(tx, ty, value, size, `dominant-baseline="central" transform="rotate(${fmt(a + 180)} ${fmt(tx)} ${fmt(ty)})" stroke="#fff" stroke-width=".7" stroke-linejoin="round" paint-order="stroke" ${extra}`);
  };
  for (const [hr, ra, dec, mag] of STARS) if (NAMES[hr] && mag < 2.1) {
    put(NAMES[hr], ra, dec, 2.1, h => [[h + 1.4, 0], [-h - 1.4, 0], [0, 2.1], [0, -2.1], [h + 1, 2], [-h - 1, 2], [h + 1, -2], [-h - 1, -2], [h + 4, 0], [-h - 4, 0]], 'font-weight="bold"');
  }
  for (const [name, [ra, dec]] of FIGURES) if (name) {
    put(name.toUpperCase(), ra, dec, 1.7, () => [0, 2, -2, 4, -4, 6, -6].flatMap(dy => [0, 3, -3, 6, -6].map(dx => [dx, dy])), 'fill-opacity=".72"');
  }
  return out;
}
let sky = {};
function stars() {
  if (sky.sign === state.sign) return sky.art; // the disc only changes with the hemisphere
  let out = figures();
  const dot = (ra, dec, size) => { const [x, y] = pt(radius(dec), state.sign * ra * 15); return `<circle cx="${x}" cy="${y}" r="${fmt(size)}" fill="#111"/>`; };
  for (const [, ra, dec, mag] of STARS) out += dot(ra, dec, Math.max(.18, .8 - mag * .14));
  for (const [ra, dec] of FAINT) out += dot(ra, dec, .16);
  sky = { sign: state.sign, art: out + names() };
  return sky.art;
}
function disc() {
  let s = '<circle r="82" fill="#fff" stroke="#111" stroke-width=".3"/><circle r="60" fill="none" stroke="#999" stroke-width=".18"/>';
  s += stars();
  for (let d = 0; d < 366; d++) {
    const dt = new Date(date0 + d * msDay);
    const a = state.sign * gmst0(dt.getTime());
    const day = dt.getUTCDate(), major = day === 1, medium = day === 10 || day === 20;
    s += line(pt(major ? 77 : medium ? 78 : 79, a), pt(81.7, a), major ? .4 : .18);
    if (major) s += label(73.4, a + state.sign * 15, months[dt.getUTCMonth()], 3, 'font-weight="bold"');
    if (medium) s += label(75.6, a, day, 1.9);
  }
  s += centre();
  return s;
}
// Horizon coordinates transformed into the polar equidistant chart. Clamp the equator by 0.1°
// so its antipode has a well-defined edge; the displacement is smaller than the printed line.
function horizon(lat) {
  const phi = (Math.abs(lat) < .1 ? state.sign * .1 : lat) * RAD;
  const points = [];
  for (let i = 0; i < 3600; i++) {
    const hour = i / 10 * RAD;
    const dec = Math.atan2(-state.sign * Math.cos(phi) * Math.cos(hour), Math.abs(Math.sin(phi)));
    const r = radius(dec / RAD);
    points.push(pt(r, -state.sign * hour / RAD));
  }
  return points;
}
// Intersect the horizon with each half-plane, leaving a 3 mm bridge for the pivot.
function clip(points, right) {
  const edge = right ? 1.5 : -1.5;
  const inside = p => right ? p[0] >= edge : p[0] <= edge;
  const result = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length], ia = inside(a), ib = inside(b);
    if (ia) result.push(a);
    if (ia !== ib) {
      const t = (edge - a[0]) / (b[0] - a[0]);
      result.push([edge, fmt(a[1] + t * (b[1] - a[1]))]);
    }
  }
  return result;
}
const path = points => points.length ? `M${points.map(p => p.join(' ')).join('L')}Z` : '';
function mask() {
  const points = horizon(state.lat), left = path(clip(points, false)), right = path(clip(points, true));
  let s = `<path d="M0 -71A71 71 0 1 1 0 71A71 71 0 1 1 0 -71Z ${left} ${right}" fill="#fff" fill-rule="evenodd" stroke="#111" stroke-width=".3"/>`;
  for (let h = 0; h < 24; h++) {
    const angle = -state.sign * ((h - state.offset) * 15 + state.lon);
    s += line(pt(69, angle), pt(70.7, angle), .3);
    s += label(66.6, angle, String(h).padStart(2, '0'), 2.7);
  }
  const pole = state.sign > 0 ? 'S' : 'N', opposite = state.sign > 0 ? 'N' : 'S';
  const east = state.sign > 0 ? 90 : -90;
  for (const [a, value] of [[0, pole], [180, opposite], [east, 'E'], [-east, 'W']]) s += label(61.8, a, value, 3.6, 'font-weight="bold"');
  s += centre();
  return s;
}
function settings() {
  const lat = $('lat').valueAsNumber, lon = $('lon').valueAsNumber, offset = $('offset').valueAsNumber;
  const date = $('date').value, time = $('time').value;
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180 || !Number.isFinite(offset) || offset < -12 || offset > 14 || !date || !time) return null;
  const parts = date.split('-').map(Number), t = time.split(':').map(Number);
  if (parts[0] < 1900 || parts[0] > 2100 || !Number.isFinite(t[0]) || !Number.isFinite(t[1])) return null;
  // Ring repeats each year; use the matching month and day in the leap-year template.
  const day = Date.UTC(year, parts[1] - 1, parts[2]);
  return { lat, lon, offset, sign: lat < 0 ? -1 : 1, day, date, time, hours: t[0] + t[1] / 60 };
}
let state;
function render() {
  state = settings();
  $('error').hidden = !!state;
  $('print').disabled = !state;
  if (!state) {
    $('error').textContent = 'Enter a latitude from −90 to 90, longitude from −180 to 180, UTC offset from −12 to +14, and a date from 1900 to 2100.';
    $('status').textContent = 'Correct the fields to update the wheel.';
    $('visible').textContent = '';
    $('print-sheet').innerHTML = '<p>Correct the fields before printing the star wheel.</p>';
    return;
  }
  const rotation = -state.sign * (gmst0(state.day) + (state.hours - state.offset) * 15 + state.lon);
  // Shown as you hold it facing the noon side of the sky: south at the bottom in the north, north in the south
  $('art').innerHTML = `<g transform="rotate(180)"><g transform="rotate(${fmt(rotation)})">${disc()}</g>${mask()}</g>`;
  $('preview-desc').textContent = `A star wheel for latitude ${state.lat} degrees, longitude ${state.lon} degrees, ${state.date} at ${state.time}, UTC offset ${state.offset} hours. The window shows stars above the horizon.`;
  $('status').textContent = `${state.date} · ${state.time} local · ${state.lat}° latitude · UTC${state.offset >= 0 ? '+' : ''}${state.offset}`;
  const lst = gmst0(state.day) + (state.hours - state.offset) * 15 + state.lon;
  const visible = STARS.filter(([hr, ra, dec]) => {
    if (!NAMES[hr]) return false;
    const altitude = Math.sin(state.lat * RAD) * Math.sin(dec * RAD) + Math.cos(state.lat * RAD) * Math.cos(dec * RAD) * Math.cos((lst - ra * 15) * RAD);
    return altitude > 0;
  }).sort((a, b) => a[3] - b[3]).map(s => NAMES[s[0]]);
  $('visible').textContent = visible.length ? `Named stars above the horizon: ${visible.join(', ')}.` : 'None of the named stars are above the horizon at this time.';
  printSheet();
}
function printSheet() {
  const caption = (lines, x, y) => lines.map((v, i) => `<text x="${x}" y="${y + i * 4}" font-family="Space Mono,monospace" font-size="2.4" fill="#111">${v}</text>`).join('');
  const page = (content, info) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 186 262" width="186mm" height="262mm"><g transform="translate(93 90)">${content}</g>${caption(info, 8, 184)}<path d="M8 252h50m-50 -2v4m50 -4v4" stroke="#111" stroke-width=".3"/>${caption(['50 mm — print at 100%'], 8, 258)}</svg>`;
  $('print-sheet').innerHTML = page(disc(), ['01 / STAR DISC — CUT AROUND THE CIRCLE', 'Pierce the centre. Leave the date scale on the disc.', 'Stars: Bright Star Catalogue, Hoffleit & Warren (1991).', 'Figures: d3-celestial, Olaf Frohn.']) +
    page(mask(), ['02 / HORIZON MASK — CUT AROUND THE CIRCLE', 'Cut out both windows; leave the centre bridge intact.', 'Pierce the centre and join over the disc with a loose fastener.', `Latitude ${state.lat} degrees; longitude ${state.lon} degrees; UTC offset ${state.offset} hours.`, 'Align a date with local clock time; hold overhead facing the labelled direction.']);
}
const now = new Date();
$('date').value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
for (const id of ['lat', 'lon', 'offset', 'date', 'time']) $(id).addEventListener('input', render);
$('print').addEventListener('click', () => { if (settings()) window.print(); });
addEventListener('beforeprint', () => { if (settings()) printSheet(); });
render();

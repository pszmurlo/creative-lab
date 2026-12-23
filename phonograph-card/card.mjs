// The card: 8 seconds of sound as a black line on paper. Height is pitch, thickness is loudness, and
// 60 mm of line is one second. Nothing else is stored: playback uses only what a camera can read back.
// All lengths are millimetres on an A6 landscape card.

export const CARD_W = 148, CARD_H = 105;
export const TRACKS = 4;                    // four lines, read like text
export const TRACK_X = 14, TRACK_LEN = 120; // each line is 2 seconds
export const TRACK_Y = 17, TRACK_PITCH = 18.5, TRACK_H = 16;
export const COL = 0.5;                     // one reading every half millimetre
export const TRACK_COLS = TRACK_LEN / COL;
export const COLS = TRACKS * TRACK_COLS;
export const RATE = 120;                    // columns per second
export const SECONDS = COLS / RATE;

export const LOW = 48, HIGH = 72;           // MIDI: C3 to C5, the two octaves people hum in
export const SEMITONE = 0.48;
export const SPARE = 0.5;                   // semitones of room past either end, for a voice that wavers
export const THIN = 0.7, THICK = 3.2;       // line thickness at the quietest and loudest
export const RANGE_DB = 30;                 // from loudest to quietest

export const RAIL = 0.3, RAIL_X0 = 12.5, RAIL_X1 = 135.5;
export const RECORD_R = 3.5;                // corner records: ring, groove, disc = 1:1:3:1:1 across
export const RECORDS = [[9, 9], [139, 9], [139, 96], [9, 96]];
export const START_X = 8, START_W = 3, START_H = 3.6;
const HOME = 'pszmurlo.github.io/creative-lab/phonograph-card/#read';

export const trackTop = t => TRACK_Y + t * TRACK_PITCH;
// Pitch to a height above the bottom rail
export const pitchToMm = p => (TRACK_H - (HIGH - LOW) * SEMITONE) / 2 + (p - LOW) * SEMITONE;
export const mmToPitch = h => LOW + (h - (TRACK_H - (HIGH - LOW) * SEMITONE) / 2) / SEMITONE;
export const levelToMm = l => THIN + (THICK - THIN) * l;
export const mmToLevel = mm => Math.max(0, Math.min(1, (mm - THIN) / (THICK - THIN)));

// pitch: MIDI number per column, NaN where the card is silent. level: 0 to 1.
export function blankCard(title = '', source = '') {
  return { title, source, pitch: new Float32Array(COLS).fill(NaN), level: new Float32Array(COLS) };
}

// Unbroken pieces of line inside each track. A leap between notes lifts the pen; a glide does not.
export function strokes(card) {
  const out = [];
  let run = null;
  for (let c = 0; c < COLS; c++) {
    const p = card.pitch[c];
    if (run && (Number.isNaN(p) || c % TRACK_COLS === 0 || Math.abs(p - card.pitch[c - 1]) > 1)) { out.push(run); run = null; }
    if (Number.isNaN(p)) continue;
    if (!run) run = { track: Math.floor(c / TRACK_COLS), from: c, to: c };
    run.to = c;
  }
  if (run) out.push(run);
  return out;
}

/* ---------- Built-in tunes ---------- */
// Notes as [MIDI, beats]; the whole tune fills the 8 seconds
const TUNES = {
  ode: { title: 'Ode to Joy', notes: [[64, 1], [64, 1], [65, 1], [67, 1], [67, 1], [65, 1], [64, 1], [62, 1], [60, 1], [60, 1], [62, 1], [64, 1], [64, 1.5], [62, .5], [62, 2]] },
  jacques: { title: 'Frère Jacques', notes: [[60, 1], [62, 1], [64, 1], [60, 1], [60, 1], [62, 1], [64, 1], [60, 1], [64, 1], [65, 1], [67, 2], [64, 1], [65, 1], [67, 2]] },
  kotek: { title: 'Wlazł kotek', notes: [[67, 1], [64, 1], [64, 1], [65, 1], [62, 1], [62, 1], [60, .5], [64, .5], [67, 2], [67, 1], [64, 1], [64, 1], [65, 1], [62, 1], [62, 1], [60, .5], [64, .5], [60, 2]] },
};
export const PRESETS = [['ode', 'Ode to Joy'], ['jacques', 'Frère Jacques'], ['kotek', 'Wlazł kotek'], ['slide', 'Slide whistle']];

export function preset(id) {
  if (id === 'slide') return slideWhistle();
  const { title, notes } = TUNES[id], card = blankCard(title, 'Built-in tune');
  const beats = notes.reduce((s, n) => s + n[1], 0);
  let at = 0;
  for (const [p, len] of notes) {
    const c0 = Math.round(at / beats * COLS), c1 = Math.round((at + len) / beats * COLS) - 5; // a breath between notes
    for (let c = c0; c < c1; c++) {
      const t = (c - c0) / RATE;
      card.pitch[c] = p;
      card.level[c] = Math.sqrt(1 - (1 - Math.min(1, (c - c0 + 1) / 9)) ** 2) * Math.exp(-t * 2.2);
    }
    at += len;
  }
  return card;
}

// Not notes at all but swoops, to show that the line keeps every pitch in between
function slideWhistle() {
  const card = blankCard('Slide whistle', 'Built-in tune');
  const swoops = [[50, 71, .9], [71, 49, 1], [53, 60, .45], [53, 65, .45], [53, 70, .45], [71, 49, 1.6], [49, 71, 1.5]];
  let at = 0;
  for (const [from, to, sec] of swoops) {
    const n = Math.round(sec * RATE);
    for (let i = 0; i < n && at + i < COLS; i++) {
      const u = i / (n - 1);
      card.pitch[at + i] = from + (to - from) * (u * u * (3 - 2 * u)) + (n > 100 ? .35 * Math.sin(i / 3.4) * u : 0);
      card.level[at + i] = Math.min(1, Math.sin(Math.PI * Math.min(1, u * .92 + .06)) * 1.15);
    }
    at += n + 16;
  }
  return card;
}

/* ---------- The tune in words ---------- */
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const noteName = p => { const n = Math.round(p); return NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1); };

// Held notes: { midi, from, to } in columns. Text for people who can't see the line, and a check for the reader.
export function notes(card) {
  const out = [], MIN = 9;
  const median = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
  const close = held => { if (held.v.length >= MIN) out.push({ midi: median(held.v), from: held.from, to: held.from + held.v.length }); };
  // A held note can run past the end of a line, so follow the columns, not the strokes
  let held = null, away = [];
  for (let c = 0; c <= COLS; c++) {
    const p = c < COLS ? card.pitch[c] : NaN;
    if (Number.isNaN(p)) { if (held) close(held); held = null; away = []; continue; }
    if (!held) { held = { from: c, v: [p] }; continue; }
    if (Math.abs(p - median(held.v.slice(-15))) < .6) { held.v.push(...away, p); away = []; continue; }
    away.push(p);
    if (away.length >= 5) { close(held); held = { from: c - away.length + 1, v: away }; away = []; }
  }
  return out;
}

export function describe(card) {
  const list = notes(card).map(n => noteName(n.midi));
  if (!list.length) return 'No held notes, only gliding pitch.';
  return `${list.length} ${list.length === 1 ? 'note' : 'notes'}: ${list.slice(0, 40).join(' ')}${list.length > 40 ? ' …' : ''}`;
}

/* ---------- Drawing ---------- */
const f = v => +v.toFixed(3);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function strokeOutline(card, { track, from, to }) {
  const top = [], bottom = [], base = trackTop(track) + TRACK_H;
  const at = (x, c) => { const y = base - pitchToMm(card.pitch[c]), h = levelToMm(card.level[c]) / 2; top.push([x, y - h]); bottom.push([x, y + h]); };
  const x = c => TRACK_X + (c - track * TRACK_COLS) * COL;
  at(x(from), from);
  for (let c = from; c <= to; c++) at(x(c) + COL / 2, c);
  at(x(to) + COL, to);
  return [...top, ...bottom.reverse()];
}

// Every black shape the camera relies on, as polygons and circles. The drawing and the tests share it.
export function ink(card) {
  const shapes = [];
  for (const [x, y] of RECORDS) shapes.push({ ring: [x, y, RECORD_R, RECORD_R * 5 / 7] }, { ring: [x, y, RECORD_R * 3 / 7, 0] });
  for (let t = 0; t < TRACKS; t++) {
    const y = trackTop(t), m = y + TRACK_H / 2;
    for (const r of [y, y + TRACK_H]) shapes.push({ poly: [[RAIL_X0, r - RAIL / 2], [RAIL_X1, r - RAIL / 2], [RAIL_X1, r + RAIL / 2], [RAIL_X0, r + RAIL / 2]] });
    shapes.push({ poly: [[START_X, m - START_H / 2], [START_X + START_W, m], [START_X, m + START_H / 2]] });
  }
  for (const s of strokes(card)) shapes.push({ poly: strokeOutline(card, s) });
  return shapes;
}

export function cardBody(card) {
  const d = [];
  for (const s of ink(card)) {
    if (s.poly) { d.push('M' + s.poly.map(p => f(p[0]) + ' ' + f(p[1])).join('L') + 'Z'); continue; }
    const [x, y, r0, r1] = s.ring;
    for (const r of r1 ? [r0, r1] : [r0]) d.push(`M${f(x - r)} ${y}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`);
  }
  const title = (card.title || 'Untitled').toUpperCase();
  const width = [...title].reduce((s, c) => s + (c.codePointAt(0) > 0x2e80 ? 1 : /[MW]/.test(c) ? .66 : c === ' ' ? .24 : .5), 0);
  const size = Math.min(8, 112 / width);
  return `<rect width="${CARD_W}" height="${CARD_H}" fill="#fff"/>
<path fill="#000" fill-rule="evenodd" d="${d.join('')}"/>
<g fill="#000" font-family="'Space Mono', monospace" font-size="2.3">
<text x="16" y="${f(9 + size * .43)}" font-family="Anton, Impact, sans-serif" font-size="${f(size)}">${esc(title)}</text>
<path d="M16 95.5h50M16 94.2v2.6M66 94.2v2.6" fill="none" stroke="#000" stroke-width=".25"/>
<text x="16" y="100">50 mm</text>
<text x="132" y="96" text-anchor="end">To hear this card, show it to a camera at</text>
<text x="132" y="99.6" text-anchor="end" font-size="2" font-weight="700">${HOME}</text>
</g>`;
}

export function cardSVG(card) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_W}mm" height="${CARD_H}mm" viewBox="0 0 ${CARD_W} ${CARD_H}" role="img" aria-label="${esc(`Phonograph card, ${card.title || 'Untitled'}. ${describe(card)}`)}">
${cardBody(card)}
</svg>`;
}

// The card on a bigger sheet, with marks to cut along
export function sheetSVG(card) {
  const w = CARD_W + 16, h = CARD_H + 16, marks = [];
  for (const x of [0, CARD_W]) marks.push(`M${x} -8v6M${x} ${CARD_H + 2}v6`);
  for (const y of [0, CARD_H]) marks.push(`M-8 ${y}h6M${CARD_W + 2} ${y}h6`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="-8 -8 ${w} ${h}">
<path d="${marks.join('')}" fill="none" stroke="#000" stroke-width=".2"/>
${cardBody(card)}
</svg>`;
}

/* ---------- Voice ---------- */
const HARMONICS = [1, .42, .26, .11, .06];

// The card as sound. It sees only pitch and level, so a scanned card and a fresh one play the same way.
export function synthesize(card, sampleRate) {
  const n = Math.round(SECONDS * sampleRate), out = new Float32Array(n);
  const ease = 1 - Math.exp(-1 / (.004 * sampleRate));
  const amp = c => c < 0 || c >= COLS || Number.isNaN(card.pitch[c]) ? 0 : 10 ** (-RANGE_DB * (1 - card.level[c]) / 20);
  let phase = 0, a = 0, last = 60;
  for (let i = 0; i < n; i++) {
    const pos = i / sampleRate * RATE - .5, c0 = Math.floor(pos), u = pos - c0;
    const p0 = c0 >= 0 ? card.pitch[c0] : NaN, p1 = c0 + 1 < COLS ? card.pitch[c0 + 1] : NaN;
    if (!Number.isNaN(p0) && !Number.isNaN(p1) && Math.abs(p1 - p0) <= 1) last = p0 + (p1 - p0) * u;
    else { const p = u < .5 ? p0 : p1; if (!Number.isNaN(p)) last = p; }
    a += (amp(c0) * (1 - u) + amp(c0 + 1) * u - a) * ease;
    const hz = 440 * 2 ** ((last - 69) / 12);
    phase = (phase + hz / sampleRate) % 1;
    let v = 0;
    for (let h = 0; h < HARMONICS.length; h++) if (hz * (h + 1) < sampleRate * .45) v += HARMONICS[h] * Math.sin(2 * Math.PI * (h + 1) * phase);
    out[i] = v * a * .42 * Math.min(1, (n - i) / (.01 * sampleRate));
  }
  return out;
}

// Sound to card: follow the pitch of one voice (YIN difference function, then the smoothest path through its candidates).
import { COLS, RATE, RANGE_DB, LOW, HIGH, SPARE, blankCard } from './card.mjs';

export const SR = 16000;
const W = 512, TAU_MIN = 7, TAU_MAX = 228; // 70 Hz to 2.3 kHz: a low hum to a whistle
const midi = hz => 69 + 12 * Math.log2(hz / 440);

// Average the channels and resample to 16 kHz with a windowed sinc
export function toMono16k(channels, rate, maxSeconds = 90) {
  const len = Math.min(channels[0].length, Math.round(maxSeconds * rate));
  const mono = new Float32Array(len);
  for (const ch of channels) for (let i = 0; i < len; i++) mono[i] += ch[i] / channels.length;
  if (rate === SR) return mono;
  const step = rate / SR, cut = Math.min(1, 1 / step) * .94, half = Math.ceil(10 / cut);
  const out = new Float32Array(Math.floor(len / step));
  for (let i = 0; i < out.length; i++) {
    const c = i * step, a = Math.max(0, Math.ceil(c - half)), b = Math.min(len - 1, Math.floor(c + half));
    let s = 0, g = 0;
    for (let k = a; k <= b; k++) {
      const d = k - c, x = Math.PI * d * cut, w = (x ? Math.sin(x) / x : 1) * (.5 + .5 * Math.cos(Math.PI * d / half));
      s += mono[k] * w; g += w;
    }
    out[i] = g ? s / g : 0;
  }
  return out;
}

// Possible pitches around one moment, best first: [{ midi, cost }]
const diff = new Float32Array(TAU_MAX + 2);
export function candidates(x, centre) {
  let sum = 0;
  diff[0] = 1;
  for (let tau = 1; tau <= TAU_MAX + 1; tau++) {
    const a = Math.round(centre - (W + tau) / 2);
    let d = 0;
    for (let j = Math.max(0, a), end = Math.min(x.length - tau, a + W); j < end; j++) { const e = x[j] - x[j + tau]; d += e * e; }
    sum += d;
    diff[tau] = sum > 0 ? d * tau / sum : 1;
  }
  const out = [];
  for (let t = TAU_MIN; t <= TAU_MAX; t++) {
    const m = diff[t], l = diff[t - 1], r = diff[t + 1];
    if (m > .45 || m > l || m >= r) continue;
    const bend = l - 2 * m + r, off = bend > 0 ? (l - r) / (2 * bend) : 0;
    // Every multiple of the true period fits as well, so a longer one pays a little
    out.push({ midi: midi(SR / (t + off)), cost: Math.max(0, m) + .06 * Math.log2(t / TAU_MIN) });
  }
  return out.sort((a, b) => a.cost - b.cost).slice(0, 6);
}

export function loudness(x, centre) {
  let s = 0;
  const a = Math.max(0, Math.round(centre) - 160), b = Math.min(x.length, Math.round(centre) + 160);
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / 320);
}

// The cheapest path: small steps are free enough, octave slips are not, and silence is always an option
function smoothest(frames) {
  const REST = .42, SWITCH = .12;
  let prev = [{ cost: 0, back: null, midi: NaN }];
  for (const f of frames) {
    const next = [];
    for (const s of [{ midi: NaN, cost: f.length ? REST : 0 }, ...f]) {
      let best = null, cost = Infinity;
      for (const p of prev) {
        const quiet = Number.isNaN(p.midi), rest = Number.isNaN(s.midi);
        const move = quiet && rest ? 0 : quiet || rest ? SWITCH : .015 * Math.min(24, Math.abs(p.midi - s.midi));
        if (p.cost + move < cost) { cost = p.cost + move; best = p; }
      }
      next.push({ midi: s.midi, cost: cost + s.cost, back: best });
    }
    prev = next;
  }
  let at = prev.reduce((a, b) => b.cost < a.cost ? b : a);
  const path = new Float32Array(frames.length);
  for (let i = frames.length - 1; i >= 0; i--) { path[i] = at.midi; at = at.back; }
  return path;
}

// Where the sound begins, in samples: the first moment within 30 dB of the loudest
export function onset(x) {
  const step = SR / RATE, loud = [];
  for (let c = 0; c * step < x.length; c++) loud.push(loudness(x, c * step));
  const gate = Math.max(...loud) * 10 ** (-RANGE_DB / 20);
  const first = loud.findIndex((v, i) => v > gate && loud[i + 3] > gate);
  return Math.max(0, Math.round((first - 6) * step));
}

// How far to move the whole tune, in semitones, to keep the most of it on the card. 0 if it fits as it is,
// then whole octaves, then the nearest other key: the melody stays the same in any of them.
export function transpose(pitch) {
  const lost = k => pitch.reduce((n, p) => n + (p + k < LOW - SPARE || p + k > HIGH + SPARE), 0);
  const moves = [0, -12, 12, -24, 24];
  for (let k = 1; k < 30; k++) moves.push(-k, k);
  let best = 0, least = Infinity;
  for (const k of moves) { const n = lost(k); if (n < least - pitch.length * .01) { least = n; best = k; } }
  return best;
}

export class NoTune extends Error {}

// x: mono at 16 kHz. Returns { card, moved }, or throws NoTune rather than inventing a melody.
export function soundToCard(x, title, source) {
  const card = blankCard(title, source), step = SR / RATE, start = onset(x);
  const loud = new Float32Array(COLS), frames = [];
  for (let c = 0; c < COLS; c++) loud[c] = loudness(x, start + (c + .5) * step);
  const peak = Math.max(...loud);
  if (!(peak > .002)) throw new NoTune('quiet');
  const gate = peak * 10 ** (-RANGE_DB / 20);
  for (let c = 0; c < COLS; c++) frames.push(loud[c] > gate ? candidates(x, start + (c + .5) * step) : []);
  const path = smoothest(frames);
  // Blips shorter than 60 ms are clicks and consonants
  for (let c = 0; c < COLS;) {
    let e = c;
    while (e < COLS && !Number.isNaN(path[e])) e++;
    if (e > c && e - c < 7) path.fill(NaN, c, e);
    c = Math.max(e, c + 1);
  }
  const voiced = path.filter(p => !Number.isNaN(p));
  if (voiced.length < RATE * .4) throw new NoTune('unpitched');
  const moved = transpose(voiced);
  for (let c = 0; c < COLS; c++) {
    if (Number.isNaN(path[c])) continue;
    let p = path[c] + moved;
    while (p < LOW - SPARE) p += 12;
    while (p > HIGH + SPARE) p -= 12;
    card.pitch[c] = p;
    card.level[c] = Math.max(0, Math.min(1, 1 + 20 * Math.log10(loud[c] / peak) / RANGE_DB));
  }
  return { card, moved };
}

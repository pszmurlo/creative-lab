(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.PhonographCard = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TRACKS = 4;
  const COLS_PER_TRACK = 128;
  const TOTAL_COLS = TRACKS * COLS_PER_TRACK;
  const CARD_W_MM = 148;
  const CARD_H_MM = 105;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function makePreset(id) {
    const samples = new Array(TOTAL_COLS);
    if (id === 'beat') {
      for (let i = 0; i < TOTAL_COLS; i++) {
        const beatPos = (i % 32) / 32;
        const barIdx = Math.floor(i / 32) % 4;
        const kick = Math.exp(-beatPos * 10);
        const snare = barIdx % 2 === 1 && beatPos > 0.45 && beatPos < 0.72 ? Math.exp(-(beatPos - 0.45) * 14) * 0.85 : 0;
        const hat = (i % 8 === 0) ? 0.35 : 0;
        const amp = clamp(Math.max(kick, snare, hat), 0.04, 1);
        const pitch = snare > kick ? 0.75 : (hat > kick ? 0.9 : 0.18 + (1 - beatPos) * 0.12);
        samples[i] = { amp, pitch };
      }
      return { id: 'beat', title: 'Pulse Beat', durationSec: 3.0, source: 'Synth preset', samples };
    }

    if (id === 'bird') {
      for (let i = 0; i < TOTAL_COLS; i++) {
        const u = (i % 64) / 64;
        const chirp = u > 0.1 && u < 0.55 ? Math.sin(((u - 0.1) / 0.45) * Math.PI) : 0;
        const amp = clamp(chirp * (0.65 + 0.35 * Math.sin(i * 0.35)), 0.03, 1);
        const pitch = clamp(0.45 + 0.5 * Math.sin(u * Math.PI * 2.2), 0.1, 1);
        samples[i] = { amp, pitch };
      }
      return { id: 'bird', title: 'Dawn Chirp', durationSec: 2.8, source: 'Synth preset', samples };
    }

    if (id === 'chord') {
      for (let i = 0; i < TOTAL_COLS; i++) {
        const t = i / (TOTAL_COLS - 1);
        const env = Math.sin(t * Math.PI);
        const trem = 0.75 + 0.25 * Math.sin(i * 0.28);
        const amp = clamp(env * trem, 0.05, 1);
        const pitch = clamp(0.32 + 0.25 * Math.sin(t * Math.PI * 2), 0.1, 0.95);
        samples[i] = { amp, pitch };
      }
      return { id: 'chord', title: 'Warm Chord', durationSec: 3.6, source: 'Synth preset', samples };
    }

    // default 'chime': 8-note pentatonic music-box arpeggio
    const notes = [0.25, 0.38, 0.52, 0.65, 0.78, 0.65, 0.52, 0.88];
    const seg = TOTAL_COLS / notes.length;
    for (let i = 0; i < TOTAL_COLS; i++) {
      const nIdx = Math.min(notes.length - 1, Math.floor(i / seg));
      const local = (i - nIdx * seg) / seg;
      const amp = clamp(Math.exp(-local * 3.8) * (local < 0.04 ? local / 0.04 : 1), 0.04, 1);
      samples[i] = { amp, pitch: notes[nIdx] };
    }
    return { id: 'chime', title: 'Music Box Chime', durationSec: 3.2, source: 'Synth preset', samples };
  }

  const PRESET_IDS = Object.freeze(['chime', 'beat', 'bird', 'chord']);

  /* ---------- Audio PCM <-> Card Pattern ---------- */
  function extractPatternFromPCM(pcm, sampleRate, title) {
    if (!pcm || !pcm.length) return makePreset('chime');
    const sr = Number(sampleRate) || 44100;
    const maxSamples = Math.min(pcm.length, Math.round(sr * 5));
    const sliceLen = Math.max(1, Math.floor(maxSamples / TOTAL_COLS));
    const samples = new Array(TOTAL_COLS);
    let maxRms = 1e-6;
    const rawRms = new Float32Array(TOTAL_COLS);
    const rawZcr = new Float32Array(TOTAL_COLS);

    for (let c = 0; c < TOTAL_COLS; c++) {
      const start = c * sliceLen;
      const end = Math.min(maxSamples, start + sliceLen);
      let sumSq = 0;
      let crossings = 0;
      let prev = pcm[start] || 0;
      for (let i = start; i < end; i++) {
        const v = pcm[i] || 0;
        sumSq += v * v;
        if ((v >= 0 && prev < 0) || (v < 0 && prev >= 0)) crossings++;
        prev = v;
      }
      const n = Math.max(1, end - start);
      const rms = Math.sqrt(sumSq / n);
      if (rms > maxRms) maxRms = rms;
      rawRms[c] = rms;
      const estHz = (crossings * sr) / (2 * n);
      rawZcr[c] = clamp((estHz - 140) / 1400, 0.05, 1);
    }

    for (let c = 0; c < TOTAL_COLS; c++) {
      samples[c] = {
        amp: clamp(rawRms[c] / maxRms, 0.03, 1),
        pitch: rawZcr[c],
      };
    }

    const dur = clamp(maxSamples / sr, 1.5, 5.0);
    return {
      id: 'upload',
      title: String(title || 'Uploaded Audio').trim().slice(0, 36),
      durationSec: Math.round(dur * 10) / 10,
      source: 'Local audio file',
      samples,
    };
  }

  function synthesizePCM(card, sampleRate) {
    const sr = Math.max(8000, Math.round(sampleRate || 22050));
    const dur = clamp(Number(card?.durationSec) || 3.0, 1.0, 6.0);
    const samples = Array.isArray(card?.samples) && card.samples.length ? card.samples : makePreset('chime').samples;
    const totalFrames = Math.round(sr * dur);
    const out = new Float32Array(totalFrames);

    let phase1 = 0;
    let phase2 = 0;
    const nCols = samples.length;

    for (let i = 0; i < totalFrames; i++) {
      const pos = (i / totalFrames) * (nCols - 1);
      const i0 = Math.floor(pos);
      const i1 = Math.min(nCols - 1, i0 + 1);
      const frac = pos - i0;
      const amp = samples[i0].amp * (1 - frac) + samples[i1].amp * frac;
      const pitch = samples[i0].pitch * (1 - frac) + samples[i1].pitch * frac;

      // Map pitch [0..1] to pleasant musical frequency range 180 Hz .. 1100 Hz
      const freq = 180 + pitch * 920;
      phase1 += (2 * Math.PI * freq) / sr;
      phase2 += (2 * Math.PI * freq * 2.0) / sr;

      // Fade edges slightly to avoid clicks
      const edge = Math.min(1, i / (sr * 0.015), (totalFrames - 1 - i) / (sr * 0.02));
      const wave = 0.72 * Math.sin(phase1) + 0.28 * Math.sin(phase2);
      out[i] = clamp(wave * amp * 0.8 * edge, -1, 1);
    }
    return out;
  }

  /* ---------- Optical Line-Scan Decoder ---------- */
  // luma: Uint8Array (0=black..255=white) of size w * h covering the 4-track card region
  function decodeCardImage(luma, w, h, title) {
    const samples = new Array(TOTAL_COLS);
    const bandH = h / TRACKS;
    const threshold = 135;

    for (let tr = 0; tr < TRACKS; tr++) {
      const y0 = Math.floor(tr * bandH);
      const y1 = Math.min(h, Math.floor((tr + 1) * bandH));
      const bh = Math.max(1, y1 - y0);

      for (let col = 0; col < COLS_PER_TRACK; col++) {
        const x = Math.min(w - 1, Math.floor(((col + 0.5) / COLS_PER_TRACK) * w));
        let darkCount = 0;
        for (let y = y0; y < y1; y++) {
          if (luma[y * w + x] < threshold) darkCount++;
        }
        const amp = clamp(darkCount / (bh * 0.85), 0.03, 1);
        const idx = tr * COLS_PER_TRACK + col;
        // Derive gentle pitch contour from local amplitude derivative + track register
        const prevAmp = idx > 0 ? samples[idx - 1].amp : amp;
        const pitch = clamp(0.25 + tr * 0.12 + Math.abs(amp - prevAmp) * 0.65 + amp * 0.25, 0.1, 0.95);
        samples[idx] = { amp, pitch };
      }
    }

    return {
      id: 'scanned',
      title: String(title || 'Scanned Card').trim().slice(0, 36),
      durationSec: 3.0,
      source: 'Optical scan',
      samples,
    };
  }

  /* ---------- Printable 148x105 mm A6 Postcard SVG ---------- */
  function buildCardSVG(card, playheadCol) {
    const c = card && Array.isArray(card.samples) ? card : makePreset('chime');
    const W = 592; // 148mm * 4 px/mm
    const H = 420; // 105mm * 4 px/mm
    const M = 28;  // 7mm margin

    const els = [];
    // Corner registration marks for camera alignment
    const reg = (x, y, dx, dy) =>
      `<path d="M${x},${y + dy * 14} L${x},${y} L${x + dx * 14},${y}" fill="none" stroke="#111" stroke-width="2.5"/>`;
    els.push(reg(M, M, 1, 1));
    els.push(reg(W - M, M, -1, 1));
    els.push(reg(M, H - M, 1, -1));
    els.push(reg(W - M, H - M, -1, -1));

    // Header
    els.push(`<text x="${M + 20}" y="${M + 14}" font-family="Space Mono, monospace" font-size="13" font-weight="700" fill="#111">PHONOGRAPH CARD · ${esc(c.title.toUpperCase())}</text>`);
    els.push(`<text x="${W - M - 20}" y="${M + 14}" text-anchor="end" font-family="Space Mono, monospace" font-size="11" fill="#57544f">${c.durationSec.toFixed(1)}S · ${TRACKS}×${COLS_PER_TRACK} OPTICAL</text>`);

    // 4 variable-area optical waveform tracks
    const tx0 = M + 32;
    const tx1 = W - M - 16;
    const tw = tx1 - tx0;
    const topY = 74;
    const trackH = 62;
    const trackGap = 12;

    for (let tr = 0; tr < TRACKS; tr++) {
      const yTop = topY + tr * (trackH + trackGap);
      const yMid = yTop + trackH / 2;
      const halfMax = trackH * 0.43;

      els.push(`<text x="${M + 6}" y="${(yMid + 4).toFixed(1)}" font-family="Space Mono, monospace" font-size="10" font-weight="700" fill="#57544f">0${tr + 1}</text>`);
      els.push(`<rect x="${tx0}" y="${yTop}" width="${tw}" height="${trackH}" fill="none" stroke="#111" stroke-opacity=".2" stroke-width="1"/>`);
      els.push(`<line x1="${tx0}" y1="${yMid.toFixed(1)}" x2="${tx1}" y2="${yMid.toFixed(1)}" stroke="#111" stroke-opacity=".25" stroke-width="1"/>`);

      // Symmetric variable-area black polygon (classic 35mm optical soundtrack style)
      const topPts = [];
      const botPts = [];
      for (let col = 0; col < COLS_PER_TRACK; col++) {
        const s = c.samples[tr * COLS_PER_TRACK + col] || { amp: 0.04 };
        const x = tx0 + (col / (COLS_PER_TRACK - 1)) * tw;
        const h = Math.max(1.2, s.amp * halfMax);
        topPts.push(`${x.toFixed(1)},${(yMid - h).toFixed(1)}`);
        botPts.push(`${x.toFixed(1)},${(yMid + h).toFixed(1)}`);
      }
      els.push(`<polygon points="${topPts.join(' ')} ${botPts.reverse().join(' ')}" fill="#111"/>`);

      // Live playhead cursor if active in this track
      if (Number.isFinite(playheadCol) && playheadCol >= tr * COLS_PER_TRACK && playheadCol < (tr + 1) * COLS_PER_TRACK) {
        const px = tx0 + ((playheadCol - tr * COLS_PER_TRACK) / (COLS_PER_TRACK - 1)) * tw;
        els.push(`<line x1="${px.toFixed(1)}" y1="${yTop - 3}" x2="${px.toFixed(1)}" y2="${yTop + trackH + 3}" stroke="#c2210b" stroke-width="2.5"/>`);
      }
    }

    // 50mm calibration scale bar (200px at 4px/mm) + footer
    const calY = H - M - 12;
    els.push(`<path d="M${M + 20},${calY} h200 M${M + 20},${calY - 5} v10 M${M + 220},${calY - 5} v10" fill="none" stroke="#111" stroke-width="1.5"/>`);
    els.push(`<text x="${M + 228}" y="${calY + 4}" font-family="Space Mono, monospace" font-size="10" font-weight="700" fill="#111">50 MM SCALE</text>`);
    els.push(`<text x="${W - M - 20}" y="${calY + 4}" text-anchor="end" font-family="Space Mono, monospace" font-size="10" fill="#57544f">148×105 MM · ${esc(c.source.toUpperCase())}</text>`);

    const aria = `Phonograph card "${c.title}" (${c.durationSec.toFixed(1)} seconds, 4 optical waveform tracks, 148 by 105 mm A6 postcard with 50 mm scale check and corner registration marks).`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_W_MM}mm" height="${CARD_H_MM}mm" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aria)}">
      <rect x="0" y="0" width="${W}" height="${H}" fill="#fbfaf6"/>
      ${els.join('\n')}
    </svg>`;
  }

  return {
    TRACKS,
    COLS_PER_TRACK,
    TOTAL_COLS,
    CARD_W_MM,
    CARD_H_MM,
    PRESET_IDS,
    makePreset,
    extractPatternFromPCM,
    synthesizePCM,
    decodeCardImage,
    buildCardSVG,
  };
}));

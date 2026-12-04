(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.ReceiptWeatherTape = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MORNING_SLIP_KEY = 'morning-slip';
  const WIDTHS = Object.freeze({
    58: { mm: 58, dots: 384, label: '58 mm (384 dots)' },
    80: { mm: 80, dots: 576, label: '80 mm (576 dots)' },
  });

  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  // Explicitly labeled offline sample forecast (24 hours, Szczecin)
  const SAMPLE_FORECAST = Object.freeze({
    isSample: true,
    source: 'Sample (offline)',
    fetchedAt: '2026-12-04T08:00:00Z',
    dateLabel: '2026-12-04',
    place: { name: 'Szczecin', lat: 53.43, lon: 14.55 },
    sunrise: '07:58',
    sunset: '15:46',
    hours: Array.from({ length: 24 }, (_, i) => {
      const h = (8 + i) % 24;
      const temp = Math.round((3.5 + 3.2 * Math.sin(((h - 7) / 24) * Math.PI * 2) - (i > 15 ? 1.2 : 0)) * 10) / 10;
      const rainProb = i >= 6 && i <= 11 ? [35, 65, 85, 80, 50, 25][i - 6] : (i === 18 ? 20 : 5);
      const rainMm = i >= 7 && i <= 10 ? [0.6, 2.4, 1.8, 0.5][i - 7] : 0;
      const wind = Math.round((14 + (i >= 7 && i <= 12 ? 18 : 0) + 4 * Math.sin(i * 0.6)) * 10) / 10;
      return {
        label: `${String(h).padStart(2, '0')}:00`,
        hour: h,
        tempC: temp,
        rainProb,
        rainMm,
        windKmh: wind,
      };
    }),
  });

  function severityDots(hour) {
    if (!hour || typeof hour !== 'object') return 0;
    const rain = Number(hour.rainMm) || 0;
    const prob = Number(hour.rainProb) || 0;
    const wind = Number(hour.windKmh) || 0;
    const temp = Number(hour.tempC);
    let score = 0;
    if (rain >= 0.2 || prob >= 40) score += 1;
    if (rain >= 1.5 || prob >= 75) score += 1;
    if (wind >= 25) score += 1;
    if (wind >= 42 || (Number.isFinite(temp) && (temp <= -5 || temp >= 33))) score += 1;
    return clamp(score, 0, 4);
  }

  function extractHHMM(isoStr) {
    if (typeof isoStr !== 'string') return null;
    const m = isoStr.match(/T(\d{2}:\d{2})/);
    return m ? m[1] : null;
  }

  function normalizeOpenMeteo(json, place, fetchedAt) {
    if (!isPlainObject(json) || !isPlainObject(json.hourly) || !Array.isArray(json.hourly.time) || !json.hourly.time.length) {
      return null;
    }
    const h = json.hourly;
    const times = h.time;
    const temps = Array.isArray(h.temperature_2m) ? h.temperature_2m : [];
    const probs = Array.isArray(h.precipitation_probability) ? h.precipitation_probability : [];
    const rains = Array.isArray(h.precipitation) ? h.precipitation : [];
    const winds = Array.isArray(h.wind_speed_10m) ? h.wind_speed_10m : [];

    const count = Math.min(24, times.length);
    const hours = [];
    for (let i = 0; i < count; i++) {
      const hhmm = extractHHMM(times[i]) || `${String(i % 24).padStart(2, '0')}:00`;
      const hr = parseInt(hhmm.slice(0, 2), 10) || 0;
      hours.push({
        label: hhmm,
        hour: hr,
        tempC: Number.isFinite(Number(temps[i])) ? Number(temps[i]) : 0,
        rainProb: Number.isFinite(Number(probs[i])) ? clamp(Number(probs[i]), 0, 100) : 0,
        rainMm: Number.isFinite(Number(rains[i])) ? Math.max(0, Number(rains[i])) : 0,
        windKmh: Number.isFinite(Number(winds[i])) ? Math.max(0, Number(winds[i])) : 0,
      });
    }

    const daily = isPlainObject(json.daily) ? json.daily : {};
    const sunrise = Array.isArray(daily.sunrise) ? extractHHMM(daily.sunrise[0]) : null;
    const sunset = Array.isArray(daily.sunset) ? extractHHMM(daily.sunset[0]) : null;
    const dateLabel = typeof times[0] === 'string' && times[0].length >= 10 ? times[0].slice(0, 10) : '';

    return {
      isSample: false,
      source: 'Open-Meteo',
      fetchedAt: fetchedAt || new Date().toISOString(),
      dateLabel,
      place: {
        name: (place && place.name ? String(place.name) : 'Custom').trim().slice(0, 48),
        lat: Number(place?.lat) || 0,
        lon: Number(place?.lon) || 0,
      },
      sunrise: sunrise || '—',
      sunset: sunset || '—',
      hours,
    };
  }

  /* ---------- Cross-piece Morning Slip Storage Contract ---------- */
  function readMorningSlipPlace(storage) {
    const st = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!st) return null;
    try {
      const raw = st.getItem(MORNING_SLIP_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!isPlainObject(parsed) || !isPlainObject(parsed.place)) return null;
      const p = parsed.place;
      const lat = Number(p.lat), lon = Number(p.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 48) : 'Saved place';
      return { name, lat: clamp(lat, -85, 85), lon: clamp(lon, -180, 180) };
    } catch {
      return null;
    }
  }

  function writeMorningSlipPlace(place, storage) {
    const st = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!st || !isPlainObject(place)) return false;
    const lat = Number(place.lat), lon = Number(place.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
    try {
      let existing = {};
      const raw = st.getItem(MORNING_SLIP_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (isPlainObject(parsed)) existing = parsed;
      }
      const merged = Object.assign({}, existing, {
        place: {
          name: String(place.name || 'Custom').trim().slice(0, 48),
          lat: clamp(lat, -85, 85),
          lon: clamp(lon, -180, 180),
        },
      });
      st.setItem(MORNING_SLIP_KEY, JSON.stringify(merged));
      return true;
    } catch {
      return false;
    }
  }

  /* ---------- 1-bit Thermal Receipt Tape SVG Renderer ---------- */
  function sparklinePath(values, x0, y0, w, h, minV, maxV) {
    const n = values.length;
    if (!n) return '';
    const span = Math.max(0.001, maxV - minV);
    return values.map((v, i) => {
      const x = x0 + (n === 1 ? 0 : (i / (n - 1)) * w);
      const y = y0 + h - ((v - minV) / span) * h;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
  }

  function buildTapeSVG(tape, widthMm) {
    const spec = WIDTHS[widthMm] || WIDTHS[58];
    const W = spec.dots;
    const pad = spec.mm === 80 ? 22 : 16;
    const inner = W - pad * 2;
    const fs = spec.mm === 80 ? 15 : 12;
    const fsSm = spec.mm === 80 ? 12 : 10;
    const hours = Array.isArray(tape?.hours) && tape.hours.length ? tape.hours : SAMPLE_FORECAST.hours;

    const temps = hours.map(x => x.tempC);
    const rains = hours.map(x => x.rainMm);
    const probs = hours.map(x => x.rainProb);
    const winds = hours.map(x => x.windKmh);

    const tMin = Math.min(...temps), tMax = Math.max(...temps);
    const totalRain = rains.reduce((a, b) => a + b, 0);
    const maxRain = Math.max(2, ...rains);
    const maxWind = Math.max(20, ...winds);
    const peakWind = Math.max(...winds);

    const els = [];
    let y = 26;

    // Perforated top tear
    let tearTop = `M0,10 `;
    for (let x = 0; x < W; x += 12) tearTop += `L${x + 6},2 L${x + 12},10 `;
    els.push(`<path d="${tearTop}" fill="none" stroke="#111" stroke-width="1.5"/>`);

    // Sample banner if offline sample
    if (tape?.isSample) {
      els.push(`<rect x="${pad}" y="${y}" width="${inner}" height="28" fill="#111"/>`);
      els.push(`<text x="${W / 2}" y="${y + 19}" text-anchor="middle" font-family="Space Mono, monospace" font-size="${fsSm}" font-weight="700" fill="#fff">SAMPLE DATA (OFFLINE)</text>`);
      y += 40;
    }

    // Title & Location
    els.push(`<text x="${W / 2}" y="${y}" text-anchor="middle" font-family="Space Mono, monospace" font-size="${fs + 2}" font-weight="700" fill="#111">RECEIPT WEATHER</text>`);
    y += 20;
    const p = tape?.place || SAMPLE_FORECAST.place;
    const latS = `${Math.abs(p.lat).toFixed(2)}°${p.lat >= 0 ? 'N' : 'S'}`;
    const lonS = `${Math.abs(p.lon).toFixed(2)}°${p.lon >= 0 ? 'E' : 'W'}`;
    els.push(`<text x="${W / 2}" y="${y}" text-anchor="middle" font-family="Space Mono, monospace" font-size="${fs}" font-weight="700" fill="#111">${esc(p.name.toUpperCase())}</text>`);
    y += 16;
    els.push(`<text x="${W / 2}" y="${y}" text-anchor="middle" font-family="Space Mono, monospace" font-size="${fsSm}" fill="#111">${latS} ${lonS} · ${esc(tape?.dateLabel || '')}</text>`);
    y += 14;
    els.push(`<line x1="${pad}" y1="${y}" x2="${W - pad}" y2="${y}" stroke="#111" stroke-width="2" stroke-dasharray="6 4"/>`);
    y += 18;

    // Summary row
    els.push(`<text x="${pad}" y="${y}" font-family="Space Mono, monospace" font-size="${fsSm}" font-weight="700" fill="#111">TEMP ${tMin.toFixed(0)}..${tMax.toFixed(0)}°C</text>`);
    els.push(`<text x="${W - pad}" y="${y}" text-anchor="end" font-family="Space Mono, monospace" font-size="${fsSm}" font-weight="700" fill="#111">RAIN ${totalRain.toFixed(1)}MM</text>`);
    y += 16;
    els.push(`<text x="${pad}" y="${y}" font-family="Space Mono, monospace" font-size="${fsSm}" fill="#111">WIND MAX ${peakWind.toFixed(0)} KM/H</text>`);
    els.push(`<text x="${W - pad}" y="${y}" text-anchor="end" font-family="Space Mono, monospace" font-size="${fsSm}" fill="#111">☀ ${esc(tape?.sunrise || '—')}–${esc(tape?.sunset || '—')}</text>`);
    y += 14;
    els.push(`<line x1="${pad}" y1="${y}" x2="${W - pad}" y2="${y}" stroke="#111" stroke-width="1.5"/>`);
    y += 18;

    // Helper for sunrise/sunset marker positions along 24h index
    const findMarkerX = hhmm => {
      if (!hhmm || !hhmm.includes(':')) return null;
      const targetH = parseInt(hhmm.slice(0, 2), 10);
      const idx = hours.findIndex(hr => hr.hour === targetH);
      if (idx < 0) return null;
      return pad + (hours.length === 1 ? 0 : (idx / (hours.length - 1)) * inner);
    };
    const riseX = findMarkerX(tape?.sunrise);
    const setX = findMarkerX(tape?.sunset);

    // 3 Sparklines: Temp, Rain, Wind
    const drawSpark = (title, rangeLabel, vals, lo, hi, bars) => {
      els.push(`<text x="${pad}" y="${y}" font-family="Space Mono, monospace" font-size="${fsSm}" font-weight="700" fill="#111">${title}</text>`);
      els.push(`<text x="${W - pad}" y="${y}" text-anchor="end" font-family="Space Mono, monospace" font-size="${fsSm}" fill="#111">${rangeLabel}</text>`);
      y += 6;
      const sh = 52;
      els.push(`<rect x="${pad}" y="${y}" width="${inner}" height="${sh}" fill="none" stroke="#111" stroke-width="1.2"/>`);
      if (riseX !== null) els.push(`<line x1="${riseX.toFixed(1)}" y1="${y}" x2="${riseX.toFixed(1)}" y2="${y + sh}" stroke="#111" stroke-width="1" stroke-dasharray="3 3"/>`);
      if (setX !== null) els.push(`<line x1="${setX.toFixed(1)}" y1="${y}" x2="${setX.toFixed(1)}" y2="${y + sh}" stroke="#111" stroke-width="1" stroke-dasharray="3 3"/>`);
      if (bars) {
        const bw = Math.max(4, inner / vals.length - 2);
        vals.forEach((v, i) => {
          const bh = (v / Math.max(0.01, hi)) * (sh - 4);
          if (bh < 0.5) return;
          const bx = pad + (i / vals.length) * inner + 1;
          els.push(`<rect x="${bx.toFixed(1)}" y="${(y + sh - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="#111"/>`);
        });
      } else {
        els.push(`<path d="${sparklinePath(vals, pad + 3, y + 4, inner - 6, sh - 8, lo, hi)}" fill="none" stroke="#111" stroke-width="2.5" stroke-linejoin="round"/>`);
      }
      y += sh + 18;
    };

    drawSpark('1. TEMPERATURE (°C)', `${tMin.toFixed(0)}° / ${tMax.toFixed(0)}°`, temps, tMin - 1, tMax + 1, false);
    drawSpark('2. RAIN (MM)', `MAX ${Math.max(...rains).toFixed(1)}MM · ${Math.max(...probs)}%`, rains, 0, maxRain, true);
    drawSpark('3. WIND (KM/H)', `PEAK ${peakWind.toFixed(0)} KM/H`, winds, 0, maxWind, false);

    // Punched-dot severity track (every 2 hours = 12 crisp rows)
    els.push(`<line x1="${pad}" y1="${y - 6}" x2="${W - pad}" y2="${y - 6}" stroke="#111" stroke-width="1.5"/>`);
    y += 10;
    els.push(`<text x="${pad}" y="${y}" font-family="Space Mono, monospace" font-size="${fsSm}" font-weight="700" fill="#111">4. PUNCHED SEVERITY TRACK</text>`);
    y += 16;

    for (let i = 0; i < hours.length; i += 2) {
      const hr = hours[i];
      const dots = severityDots(hr);
      els.push(`<text x="${pad}" y="${y}" font-family="Space Mono, monospace" font-size="${fsSm}" fill="#111">${esc(hr.label)}  ${hr.tempC.toFixed(0).padStart(3, ' ')}°C  ${hr.rainMm.toFixed(1)}mm</text>`);
      for (let d = 0; d < 4; d++) {
        const cx = W - pad - (3 - d) * 14 - 4;
        if (d < dots) {
          els.push(`<circle cx="${cx}" cy="${y - 4}" r="4.2" fill="#111"/>`);
        } else {
          els.push(`<circle cx="${cx}" cy="${y - 4}" r="3.8" fill="none" stroke="#111" stroke-width="1.2"/>`);
        }
      }
      y += 17;
    }

    y += 4;
    els.push(`<text x="${pad}" y="${y}" font-family="Space Mono, monospace" font-size="${fsSm - 1}" fill="#111">DOTS: ○ CALM · ● DAMP · ●● WET · ●●●+ WINDY/ROUGH</text>`);
    y += 14;
    els.push(`<line x1="${pad}" y1="${y}" x2="${W - pad}" y2="${y}" stroke="#111" stroke-width="1.5" stroke-dasharray="4 4"/>`);
    y += 16;

    // Footer metadata & attribution
    const fetchShort = typeof tape?.fetchedAt === 'string' ? tape.fetchedAt.replace('T', ' ').slice(0, 16) + ' UTC' : '';
    els.push(`<text x="${pad}" y="${y}" font-family="Space Mono, monospace" font-size="${fsSm - 1}" fill="#111">SRC: ${esc(tape?.source || 'Open-Meteo')} · ${spec.mm}MM/${W}DOT</text>`);
    y += 14;
    els.push(`<text x="${pad}" y="${y}" font-family="Space Mono, monospace" font-size="${fsSm - 1}" fill="#111">FETCHED: ${esc(fetchShort)}</text>`);
    y += 22;

    // Perforated bottom tear
    let tearBot = `M0,${y - 8} `;
    for (let x = 0; x < W; x += 12) tearBot += `L${x + 6},${y} L${x + 12},${y - 8} `;
    els.push(`<path d="${tearBot}" fill="none" stroke="#111" stroke-width="1.5"/>`);
    const H = y + 8;

    const heightMm = ((H / W) * spec.mm).toFixed(1);
    const aria = `24-hour thermal receipt weather tape for ${p.name} (${spec.mm} mm, ${tape?.isSample ? 'sample offline data' : tape?.source}): temperature ${tMin.toFixed(0)} to ${tMax.toFixed(0)} degrees Celsius, total rain ${totalRain.toFixed(1)} mm, peak wind ${peakWind.toFixed(0)} km/h.`;

    return {
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${spec.mm}mm" height="${heightMm}mm" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aria)}">
        <rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>
        ${els.join('\n')}
      </svg>`,
      widthDots: W,
      heightDots: H,
      widthMm: spec.mm,
      heightMm: Number(heightMm),
    };
  }

  /* ---------- Optional Web Serial ESC/POS GS v 0 Raster Encoder ---------- */
  // monochromePixels: Uint8Array of length widthDots * heightDots (1 = black dot, 0 = white)
  function encodeEscPosRaster(monochromePixels, widthDots, heightDots) {
    const w = Math.max(8, Math.round(widthDots));
    const h = Math.max(1, Math.round(heightDots));
    const rowBytes = Math.ceil(w / 8);
    const header = [
      0x1b, 0x40,                         // ESC @ (initialize)
      0x1d, 0x76, 0x30, 0x00,             // GS v 0 m=0 (normal raster)
      rowBytes & 0xff, (rowBytes >> 8) & 0xff,
      h & 0xff, (h >> 8) & 0xff,
    ];
    const footer = [0x1b, 0x64, 0x04, 0x1d, 0x56, 0x42, 0x00]; // feed 4 lines + partial cut
    const out = new Uint8Array(header.length + rowBytes * h + footer.length);
    out.set(header, 0);

    let off = header.length;
    for (let y = 0; y < h; y++) {
      for (let bx = 0; bx < rowBytes; bx++) {
        let byte = 0;
        for (let bit = 0; bit < 8; bit++) {
          const x = bx * 8 + bit;
          if (x < w && monochromePixels[y * w + x]) {
            byte |= (0x80 >> bit);
          }
        }
        out[off++] = byte;
      }
    }
    out.set(footer, off);
    return out;
  }

  return {
    MORNING_SLIP_KEY,
    WIDTHS,
    SAMPLE_FORECAST,
    severityDots,
    normalizeOpenMeteo,
    readMorningSlipPlace,
    writeMorningSlipPlace,
    buildTapeSVG,
    encodeEscPosRaster,
  };
}));

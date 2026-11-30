(function (root, factory) {
  const api = factory();
  root.StreetTimeMachine = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_SEED = 271828;
  const RADII = [120, 200, 320];
  const SCENARIOS = Object.freeze({
    current: {
      label: 'Current palette',
      description: 'The original Street Diorama presentation, with no procedural treatment.',
    },
    golden: {
      label: 'Golden light',
      description: 'A warm, low-angle lighting interpretation with seeded cast shadows.',
      tones: {
        bg: '#f5bd68', ground: '#f3d9a1', slabL: '#d9a76f', slabR: '#c38c5c',
        roof: '#ffe9bd', wallL: '#f5d2a0', wallR: '#d79f72', road: '#b9876c',
        water: '#86b4bd', green: '#b4b36c', line: '#6b4635', text: '#352016', dim: '#73523f',
      },
      strength: .56,
      shadow: 'rgba(92, 47, 20, .24)', accent: '#fff2c5', detail: '#9b5b32',
    },
    rain: {
      label: 'Blue rain',
      description: 'A cool, wet-weather interpretation with reflective roads and seeded rain.',
      tones: {
        bg: '#5e7885', ground: '#92a5aa', slabL: '#607580', slabR: '#495e6a',
        roof: '#bacbd0', wallL: '#8299a3', wallR: '#5f7782', road: '#4c626e',
        water: '#416f82', green: '#617f72', line: '#203d4b', text: '#0d2834', dim: '#345665',
      },
      strength: .62,
      shadow: 'rgba(17, 47, 61, .18)', accent: '#e5fbff', detail: 'rgba(190, 234, 244, .72)',
    },
    winter: {
      label: 'Winter paper',
      description: 'A snowy-paper interpretation with cool shadows and seeded roof and ground snow.',
      tones: {
        bg: '#d9e4ea', ground: '#f7fbfc', slabL: '#b7cad5', slabR: '#99b2bf',
        roof: '#ffffff', wallL: '#e0ebef', wallR: '#aec3cc', road: '#b7c8ce',
        water: '#b4d7e2', green: '#d5e4de', line: '#607c88', text: '#203744', dim: '#607985',
      },
      strength: .76,
      shadow: 'rgba(78, 117, 132, .2)', accent: '#ffffff', detail: '#c6dce5',
    },
    garden: {
      label: 'Greening study',
      description: 'A speculative planted-roof and solar-canopy interpretation; mapped footprints stay unchanged.',
      tones: {
        bg: '#d9dfc9', ground: '#dce4ca', slabL: '#9aa78a', slabR: '#7f907a',
        roof: '#dbe5c8', wallL: '#c8d5b8', wallR: '#96ac92', road: '#aab1a0',
        water: '#8bbfc0', green: '#6f9b64', line: '#315443', text: '#173728', dim: '#55725f',
      },
      strength: .58,
      shadow: 'rgba(31, 76, 48, .19)', accent: '#3f7650', detail: '#174f6b',
    },
  });

  const clampNumber = (value, min, max, fallback) => {
    if (value === '' || value === null || typeof value === 'boolean') return fallback;
    const n = Number(value);
    return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
  };

  function normalizeSeed(value) {
    if (value === '' || value === null || typeof value === 'boolean') return DEFAULT_SEED;
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0 || n > 4294967295) return DEFAULT_SEED;
    return Math.floor(n) >>> 0;
  }

  function scenarioKey(value) {
    return Object.hasOwn(SCENARIOS, value) ? value : 'current';
  }

  function hashSalt(text) {
    let h = 2166136261;
    const s = String(text);
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  function unit(seed, salt = '') {
    let t = (normalizeSeed(seed) ^ hashSalt(salt)) >>> 0;
    t = (t + 0x6D2B79F5) >>> 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function samples(seed, salt, count) {
    return Array.from({ length: Math.max(0, Math.floor(count) || 0) }, (_, i) => unit(seed, `${salt}:${i}`));
  }

  function mixColor(from, to, amount) {
    const read = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    const a = read(from), b = read(to);
    return `#${a.map((v, i) => Math.round(v + (b[i] - v) * amount).toString(16).padStart(2, '0')).join('')}`;
  }

  function paletteFor(base, key) {
    const name = scenarioKey(key);
    if (name === 'current') return base;
    const treatment = SCENARIOS[name];
    const result = { ...base };
    for (const [field, tone] of Object.entries(treatment.tones)) {
      result[field] = mixColor(base[field], tone, treatment.strength);
    }
    result.shadow = treatment.shadow;
    result.accent = treatment.accent;
    result.detail = treatment.detail;
    return result;
  }

  function defaultsFor(fallback = {}) {
    return {
      lat: Number.isFinite(+fallback.lat) ? +fallback.lat : 52.2497,
      lon: Number.isFinite(+fallback.lon) ? +fallback.lon : 21.0122,
      name: typeof fallback.name === 'string' && fallback.name ? fallback.name.slice(0, 120) : 'Warsaw Old Town',
      R: RADII.includes(+fallback.R) ? +fallback.R : 200,
      rot: clampNumber(fallback.rot, 0, 359, 30),
      hx: clampNumber(fallback.hx, 1, 3, 1.4),
      style: fallback.style || 'outline',
      scenario: scenarioKey(fallback.scenario),
      seed: normalizeSeed(fallback.seed),
    };
  }

  function parseLegacy(raw, out) {
    const parts = raw.split(',');
    if (parts.length < 3) return out;
    const lat = Number(parts[0]), lon = Number(parts[1]), radius = Number(parts[2]);
    if (Number.isFinite(lat) && lat >= -90 && lat <= 90) out.lat = lat;
    if (Number.isFinite(lon) && lon >= -180 && lon <= 180) out.lon = lon;
    if (RADII.includes(radius)) out.R = radius;
    try { out.name = decodeURIComponent(parts.slice(3).join(',')).slice(0, 120) || out.name; } catch {}
    return out;
  }

  function parseShareHash(hash, fallback = {}, options = {}) {
    const out = defaultsFor(fallback);
    const raw = String(hash || '').replace(/^#/, '');
    if (!raw) return out;
    if (!raw.includes('=')) return parseLegacy(raw, out);

    const params = new URLSearchParams(raw);
    if (params.has('v') && params.get('v') !== '1') return out;
    out.lat = clampNumber(params.get('lat') ?? out.lat, -90, 90, out.lat);
    out.lon = clampNumber(params.get('lon') ?? out.lon, -180, 180, out.lon);
    if (params.has('r') && RADII.includes(+params.get('r'))) out.R = +params.get('r');
    if (params.has('rot')) out.rot = Math.round(clampNumber(params.get('rot'), 0, 359, out.rot));
    if (params.has('hx')) out.hx = Number(clampNumber(params.get('hx'), 1, 3, out.hx).toFixed(1));
    if (params.has('name')) out.name = params.get('name').slice(0, 120) || out.name;
    const styles = new Set(options.styles || []);
    if (params.has('style') && (!styles.size || styles.has(params.get('style')))) out.style = params.get('style');
    out.scenario = scenarioKey(params.get('scene') || out.scenario);
    if (params.has('seed') && /^\d+$/.test(params.get('seed'))) out.seed = normalizeSeed(params.get('seed'));
    return out;
  }

  function shareHash(state) {
    const s = defaultsFor(state);
    const params = new URLSearchParams();
    params.set('v', '1');
    params.set('lat', Number(s.lat.toFixed(5)));
    params.set('lon', Number(s.lon.toFixed(5)));
    params.set('r', s.R);
    params.set('name', s.name);
    params.set('rot', Math.round(s.rot));
    params.set('hx', Number(s.hx.toFixed(1)));
    params.set('style', s.style);
    params.set('scene', s.scenario);
    params.set('seed', s.seed);
    return `#${params.toString()}`;
  }

  return Object.freeze({
    DEFAULT_SEED,
    SCENARIOS,
    normalizeSeed,
    unit,
    samples,
    paletteFor,
    parseShareHash,
    shareHash,
  });
});

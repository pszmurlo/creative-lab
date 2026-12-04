(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.LabBench = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STORAGE_KEY = 'creative-lab-bench';
  const CHANNEL_NAME = 'creative-lab-bench';
  const OUTPUT_MODES = ['screen', 'print', 'plot'];
  const OUTPUT_LABELS = { screen: 'Screen', print: 'Print', plot: 'Plot' };
  const LAB_START_ISO = '2026-11-18T10:20:07.000Z';
  const RAD = Math.PI / 180;
  const DEG = 180 / Math.PI;
  const MDAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const PRESETS = [
    { id: 'now', label: 'Now' },
    { id: 'summer-solstice', label: 'Summer solstice' },
    { id: 'winter-solstice', label: 'Winter solstice' },
    { id: 'equinox', label: 'Equinox' },
    { id: 'solar-noon', label: 'Solar noon' },
    { id: 'blue-hour', label: 'Blue hour' },
    { id: 'lab-start', label: 'Lab day 1' },
  ];

  function defaultTz() {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Warsaw';
    } catch {
      return 'Europe/Warsaw';
    }
  }

  const DEFAULTS = Object.freeze({
    place: 'Szczecin',
    lat: 53.43,
    lon: 14.55,
    tz: defaultTz(),
    at: null,
    output: 'screen',
  });

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function validTz(tz) {
    if (typeof tz !== 'string' || !tz.trim()) return null;
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tz.trim() });
      return tz.trim();
    } catch {
      return null;
    }
  }

  function sanitizeAt(at) {
    if (at === null || at === undefined || at === '') return null;
    const d = at instanceof Date ? at : new Date(String(at));
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }

  function sanitizeContext(raw, base) {
    const fallback = base || DEFAULTS;
    const src = isPlainObject(raw) ? raw : {};

    const latRaw = typeof src.lat === 'string' && src.lat.trim() === '' ? NaN : Number(src.lat);
    const lonRaw = typeof src.lon === 'string' && src.lon.trim() === '' ? NaN : Number(src.lon);
    const lat = Number.isFinite(latRaw) ? Math.round(clamp(latRaw, -85, 85) * 10000) / 10000 : fallback.lat;
    const lon = Number.isFinite(lonRaw) ? Math.round(clamp(lonRaw, -180, 180) * 10000) / 10000 : fallback.lon;

    let place = fallback.place;
    if (typeof src.place === 'string') {
      const trimmed = src.place.trim().slice(0, 60);
      if (trimmed) place = trimmed;
    }

    const tz = validTz(src.tz) || fallback.tz || DEFAULTS.tz;
    const at = Object.prototype.hasOwnProperty.call(src, 'at') ? sanitizeAt(src.at) : fallback.at;
    const output = OUTPUT_MODES.includes(src.output) ? src.output : fallback.output;

    return { place, lat, lon, tz, at, output };
  }

  function readRawStorage(storage) {
    const st = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!st) return null;
    try {
      const raw = st.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return isPlainObject(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  function writeStorage(ctx, storage) {
    const st = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!st) return false;
    try {
      const existing = readRawStorage(st) || {};
      const merged = Object.assign({}, existing, {
        place: ctx.place,
        lat: ctx.lat,
        lon: ctx.lon,
        tz: ctx.tz,
        at: ctx.at,
        output: ctx.output,
      });
      st.setItem(STORAGE_KEY, JSON.stringify(merged));
      return true;
    } catch {
      return false;
    }
  }

  function parseSearch(search) {
    const q = typeof search === 'string'
      ? search
      : (typeof location !== 'undefined' ? location.search : '');
    if (!q || q === '?') return null;
    const params = new URLSearchParams(q.startsWith('?') ? q.slice(1) : q);
    const out = {};
    let hasAny = false;
    if (params.has('lat')) { out.lat = params.get('lat'); hasAny = true; }
    if (params.has('lon')) { out.lon = params.get('lon'); hasAny = true; }
    if (params.has('place')) { out.place = params.get('place'); hasAny = true; }
    if (params.has('at')) { out.at = params.get('at'); hasAny = true; }
    if (params.has('output')) { out.output = params.get('output'); hasAny = true; }
    if (params.has('tz')) { out.tz = params.get('tz'); hasAny = true; }
    return hasAny ? out : null;
  }

  function hasURLParams(search) {
    const parsed = parseSearch(search);
    if (!parsed) return false;
    return ['lat', 'lon', 'place', 'at', 'output', 'tz'].some(k => {
      if (!Object.prototype.hasOwnProperty.call(parsed, k)) return false;
      return parsed[k] !== null && String(parsed[k]).trim() !== '';
    });
  }

  function hasStored(storage) {
    return readRawStorage(storage) !== null;
  }

  function toURL(baseUrl, ctx, now) {
    const c = sanitizeContext(ctx);
    const d = resolveDate(c, now);
    const params = new URLSearchParams({
      lat: c.lat.toFixed(4).replace(/\.?0+$/, ''),
      lon: c.lon.toFixed(4).replace(/\.?0+$/, ''),
      place: c.place,
      at: d.toISOString(),
      output: c.output,
    });
    if (c.tz) params.set('tz', c.tz);
    const base = String(baseUrl || '');
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}${params.toString()}`;
  }

  /* ---------- Solar & Date Math (Spencer 1971) ---------- */
  function resolveDate(ctx, now) {
    if (ctx && ctx.at) {
      const d = new Date(ctx.at);
      if (Number.isFinite(d.getTime())) return d;
    }
    return now instanceof Date ? new Date(now.getTime()) : new Date();
  }

  function doy(date) {
    const d = date instanceof Date ? date : new Date(date);
    const start = Date.UTC(d.getUTCFullYear(), 0, 0);
    const cur = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    return clamp(Math.round((cur - start) / 86400000), 1, 365);
  }

  function meridianFromLon(lon) {
    return Math.round(clamp(Number(lon) || 0, -180, 180) / 15) * 15;
  }

  function localClockMinutes(date, lon, tz) {
    const d = date instanceof Date ? date : new Date(date);
    const zone = validTz(tz);
    if (zone) {
      try {
        const parts = new Intl.DateTimeFormat('en-GB', {
          timeZone: zone,
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).formatToParts(d);
        const hh = Number(parts.find(p => p.type === 'hour')?.value);
        const mm = Number(parts.find(p => p.type === 'minute')?.value);
        if (Number.isFinite(hh) && Number.isFinite(mm)) {
          return ((hh % 24) * 60 + mm) % 1440;
        }
      } catch {
        // fallback below
      }
    }
    const utcMins = d.getUTCHours() * 60 + d.getUTCMinutes();
    const offsetMins = meridianFromLon(lon) * 4;
    return ((utcMins + offsetMins) % 1440 + 1440) % 1440;
  }

  function ephemeris(dayOfYear) {
    const g = 2 * Math.PI * (clamp(dayOfYear, 1, 365) - 1) / 365;
    const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g)
      - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
      - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    const eotMin = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g)
      - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    return { decl, declDeg: decl * DEG, eotMin };
  }

  function solarInfo(lat, lon, date) {
    const d = date instanceof Date ? date : new Date(date);
    const day = doy(d);
    const { decl, declDeg, eotMin } = ephemeris(day);
    const utcMins = d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60;
    const solarMins = ((utcMins + 4 * lon + eotMin) % 1440 + 1440) % 1440;
    const H = (solarMins / 60 - 12) * 15 * RAD;
    const phi = clamp(lat, -85, 85) * RAD;
    const sE = -Math.cos(decl) * Math.sin(H);
    const sN = Math.cos(phi) * Math.sin(decl) - Math.sin(phi) * Math.cos(decl) * Math.cos(H);
    const sU = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(H);
    const altDeg = Math.asin(clamp(sU, -1, 1)) * DEG;
    const azDeg = (Math.atan2(sE, sN) * DEG + 360) % 360;

    // Sunrise/sunset hour angle for -0.833 deg (refraction + solar disc)
    const cosH0 = (Math.sin(-0.833 * RAD) - Math.sin(phi) * Math.sin(decl)) / (Math.cos(phi) * Math.cos(decl));
    let daylightHours, riseUtcMin = null, setUtcMin = null;
    if (cosH0 <= -1) {
      daylightHours = 24;
    } else if (cosH0 >= 1) {
      daylightHours = 0;
    } else {
      const h0Deg = Math.acos(cosH0) * DEG;
      daylightHours = (2 * h0Deg) / 15;
      const noonUtc = 720 - 4 * lon - eotMin;
      riseUtcMin = ((noonUtc - h0Deg * 4) % 1440 + 1440) % 1440;
      setUtcMin = ((noonUtc + h0Deg * 4) % 1440 + 1440) % 1440;
    }

    return { altDeg, azDeg, declDeg, eotMin, solarMins, daylightHours, riseUtcMin, setUtcMin };
  }

  function computePreset(id, ctx, now) {
    const c = sanitizeContext(ctx);
    const ref = now instanceof Date ? new Date(now.getTime()) : new Date();
    const cur = resolveDate(c, ref);
    const y = cur.getUTCFullYear();
    const lonOffsetMs = Math.round(meridianFromLon(c.lon) * 4 * 60000);

    if (id === 'now') return null;
    if (id === 'lab-start') return LAB_START_ISO;

    if (id === 'summer-solstice') {
      return new Date(Date.UTC(y, 5, 21, 12, 0, 0) - lonOffsetMs).toISOString();
    }
    if (id === 'winter-solstice') {
      return new Date(Date.UTC(y, 11, 21, 12, 0, 0) - lonOffsetMs).toISOString();
    }
    if (id === 'equinox') {
      return new Date(Date.UTC(y, 2, 20, 12, 0, 0) - lonOffsetMs).toISOString();
    }

    const baseDayUtc = Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth(), cur.getUTCDate(), 0, 0, 0);
    const { decl, eotMin } = ephemeris(doy(cur));
    const noonUtcMin = 720 - 4 * c.lon - eotMin;

    if (id === 'solar-noon') {
      return new Date(baseDayUtc + Math.round(noonUtcMin * 60000)).toISOString();
    }

    if (id === 'blue-hour') {
      const phi = clamp(c.lat, -85, 85) * RAD;
      const targetAlt = -4 * RAD;
      const cosH = (Math.sin(targetAlt) - Math.sin(phi) * Math.sin(decl)) / (Math.cos(phi) * Math.cos(decl));
      if (cosH > -1 && cosH < 1) {
        const hDeg = Math.acos(cosH) * DEG;
        const blueUtcMin = noonUtcMin + hDeg * 4;
        return new Date(baseDayUtc + Math.round(blueUtcMin * 60000)).toISOString();
      }
      // Polar day/night fallback: solar midnight or evening 21:00 local
      return new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth(), cur.getUTCDate(), 21, 0, 0) - lonOffsetMs).toISOString();
    }

    return c.at;
  }

  function fmtDateShort(date, tz) {
    const d = date instanceof Date ? date : new Date(date);
    const zone = validTz(tz);
    if (zone) {
      try {
        return new Intl.DateTimeFormat('en-GB', {
          timeZone: zone,
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).format(d);
      } catch {
        // fallback
      }
    }
    const day = doy(d);
    let rem = day, m = 0;
    while (m < 11 && rem > MDAYS[m]) rem -= MDAYS[m++];
    const mins = localClockMinutes(d, 0);
    const hh = String(Math.floor(mins / 60)).padStart(2, '0');
    const mm = String(mins % 60).padStart(2, '0');
    return `${MONTHS[m]} ${rem}, ${hh}:${mm}`;
  }

  /* ---------- Cross-tab Bus + Pin Controller ---------- */
  function createController(opts) {
    const o = opts || {};
    const storage = o.storage !== undefined ? o.storage : (typeof localStorage !== 'undefined' ? localStorage : null);
    const tabId = Math.random().toString(36).slice(2, 10);
    let pinned = false;
    let pendingRemote = null;
    const listeners = new Set();

    // Load initial state: stored -> URL params override
    const stored = readRawStorage(storage);
    let state = sanitizeContext(stored, DEFAULTS);
    const urlRaw = parseSearch(o.search);
    if (urlRaw) state = sanitizeContext(urlRaw, state);

    let channel = null;
    if (typeof o.createChannel === 'function') {
      channel = o.createChannel(CHANNEL_NAME);
    } else if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(CHANNEL_NAME);
        if (channel && typeof channel.unref === 'function') channel.unref();
      } catch {
        channel = null;
      }
    }

    function notify(ctx, meta) {
      for (const fn of Array.from(listeners)) {
        try { fn(ctx, meta); } catch {}
      }
    }

    function handleIncoming(raw, senderId) {
      if (senderId && senderId === tabId) return;
      const next = sanitizeContext(raw, state);
      if (pinned) {
        pendingRemote = next;
        return;
      }
      state = next;
      notify(get(), { source: 'remote' });
    }

    if (channel) {
      channel.onmessage = ev => {
        const msg = ev && ev.data;
        if (!isPlainObject(msg) || !isPlainObject(msg.ctx)) return;
        handleIncoming(msg.ctx, msg.tabId);
      };
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('storage', ev => {
        if (ev.key !== STORAGE_KEY || !ev.newValue) return;
        try {
          const parsed = JSON.parse(ev.newValue);
          if (isPlainObject(parsed)) handleIncoming(parsed, null);
        } catch {}
      });
    }

    function get() {
      return Object.assign({}, state);
    }

    function set(patch, meta) {
      const source = (meta && meta.source) || 'local';
      state = sanitizeContext(Object.assign({}, state, patch), state);
      writeStorage(state, storage);
      if (channel && typeof channel.postMessage === 'function') {
        try { channel.postMessage({ tabId, ctx: state }); } catch {}
      }
      notify(get(), { source });
      return get();
    }

    function isPinned() {
      return pinned;
    }

    function setPinned(val) {
      const nextPin = Boolean(val);
      if (nextPin === pinned) return pinned;
      pinned = nextPin;
      if (!pinned && pendingRemote) {
        state = pendingRemote;
        pendingRemote = null;
        notify(get(), { source: 'unpin' });
      }
      return pinned;
    }

    function subscribe(fn) {
      if (typeof fn !== 'function') return () => {};
      listeners.add(fn);
      return () => listeners.delete(fn);
    }

    function close() {
      if (channel && typeof channel.close === 'function') {
        try { channel.close(); } catch {}
      }
      channel = null;
    }

    return {
      get,
      set,
      subscribe,
      isPinned,
      setPinned,
      hasURLParams: () => hasURLParams(o.search),
      hasStored: () => hasStored(storage),
      handleIncoming,
      close,
    };
  }

  /* ---------- Injectable Compact Bar ---------- */
  function injectBarStyles() {
    if (typeof document === 'undefined') return;
    if (document.getElementById('lab-bench-style')) return;
    const style = document.createElement('style');
    style.id = 'lab-bench-style';
    style.textContent = `
      .lab-bench-bar {
        display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px;
        padding: 8px max(16px, 4vw); border-bottom: 1px solid var(--line, #111);
        background: var(--bg, #e9e6df); color: var(--fg, #111);
        font: 12px/1.3 var(--mono, monospace);
      }
      .lab-bench-bar .lb-link {
        display: inline-flex; align-items: center; min-block-size: 44px; padding: 0 4px;
        font-weight: 700; letter-spacing: .1em; text-transform: uppercase;
        text-decoration: none; color: var(--acc-text, #c2210b);
      }
      .lab-bench-bar .lb-info {
        display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px;
        flex: 1 1 220px; min-width: 0; color: var(--fg, #111);
      }
      .lab-bench-bar .lb-place { font-weight: 700; }
      .lab-bench-bar .lb-meta { color: var(--dim, #57544f); }
      .lab-bench-bar .lb-acts { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
      .lab-bench-bar button {
        min-block-size: 44px; padding: 8px 12px; font: 700 11px var(--mono, monospace);
        letter-spacing: .08em; text-transform: uppercase;
        border: 2px solid var(--line, #111); background: none; color: var(--fg, #111); cursor: pointer;
      }
      .lab-bench-bar button[aria-pressed="true"] {
        background: var(--fg, #111); color: var(--bg, #e9e6df); border-color: var(--fg, #111);
      }
      @media (prefers-reduced-motion: reduce) {
        .lab-bench-bar * { transition: none !important; }
      }
      @media print {
        .lab-bench-bar { display: none !important; }
      }
    `;
    document.head.appendChild(style);
  }

  function resolveBenchHref() {
    if (typeof document === 'undefined') return '../bench/';
    const script = document.querySelector('script[src*="shared/bench.js"]');
    if (script) {
      const src = script.getAttribute('src') || '';
      if (src.startsWith('../')) return '../bench/';
      if (src.startsWith('./') || src.startsWith('shared/')) return 'bench/';
    }
    return '../bench/';
  }

  function mountBar(ctrl, targetEl) {
    if (typeof document === 'undefined') return null;
    if (document.querySelector('.lab-bench-bar')) return document.querySelector('.lab-bench-bar');
    injectBarStyles();

    const bar = document.createElement('aside');
    bar.className = 'lab-bench-bar';
    bar.setAttribute('aria-label', 'Shared Bench context');

    const link = document.createElement('a');
    link.className = 'lb-link';
    link.href = resolveBenchHref();
    link.textContent = 'Bench';

    const info = document.createElement('div');
    info.className = 'lb-info';
    const placeEl = document.createElement('span');
    placeEl.className = 'lb-place';
    const metaEl = document.createElement('span');
    metaEl.className = 'lb-meta';
    info.append(placeEl, metaEl);

    const acts = document.createElement('div');
    acts.className = 'lb-acts';

    const outBtn = document.createElement('button');
    outBtn.type = 'button';
    outBtn.title = 'Cycle output mode';
    outBtn.onclick = () => {
      const cur = ctrl.get().output;
      const next = OUTPUT_MODES[(OUTPUT_MODES.indexOf(cur) + 1) % OUTPUT_MODES.length];
      ctrl.set({ output: next }, { source: 'bar' });
    };

    const nowBtn = document.createElement('button');
    nowBtn.type = 'button';
    nowBtn.textContent = 'Now';
    nowBtn.title = 'Reset Bench time to now';
    nowBtn.onclick = () => ctrl.set({ at: null }, { source: 'bar' });

    const pinBtn = document.createElement('button');
    pinBtn.type = 'button';
    pinBtn.textContent = 'Pin';
    pinBtn.setAttribute('aria-pressed', String(ctrl.isPinned()));
    pinBtn.title = 'Freeze this tab from remote Bench updates';
    pinBtn.onclick = () => {
      const next = !ctrl.isPinned();
      ctrl.setPinned(next);
      pinBtn.setAttribute('aria-pressed', String(next));
      pinBtn.textContent = next ? 'Pinned' : 'Pin';
    };

    acts.append(outBtn, nowBtn, pinBtn);
    bar.append(link, info, acts);

    function renderBar(ctx) {
      const c = ctx || ctrl.get();
      const d = resolveDate(c);
      const latS = `${Math.abs(c.lat).toFixed(2)}°${c.lat >= 0 ? 'N' : 'S'}`;
      const lonS = `${Math.abs(c.lon).toFixed(2)}°${c.lon >= 0 ? 'E' : 'W'}`;
      placeEl.textContent = `${c.place} (${latS}, ${lonS})`;
      metaEl.textContent = `${c.at ? fmtDateShort(d, c.tz) : `Live (${fmtDateShort(d, c.tz)})`} · ${OUTPUT_LABELS[c.output] || c.output}`;
      outBtn.textContent = `Out: ${OUTPUT_LABELS[c.output] || c.output}`;
      pinBtn.setAttribute('aria-pressed', String(ctrl.isPinned()));
      pinBtn.textContent = ctrl.isPinned() ? 'Pinned' : 'Pin';
    }

    renderBar(ctrl.get());
    ctrl.subscribe(renderBar);

    if (targetEl && targetEl.parentNode) {
      targetEl.parentNode.insertBefore(bar, targetEl);
    } else {
      const main = document.querySelector('main');
      if (main && main.parentNode) main.parentNode.insertBefore(bar, main);
      else if (document.body) document.body.prepend(bar);
    }
    return bar;
  }

  const defaultCtrl = createController();

  if (typeof document !== 'undefined') {
    const autoScript = document.querySelector('script[src*="shared/bench.js"][data-bench-bar]');
    if (autoScript) {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => mountBar(defaultCtrl));
      } else {
        mountBar(defaultCtrl);
      }
    }
  }

  return {
    STORAGE_KEY,
    CHANNEL_NAME,
    OUTPUT_MODES,
    PRESETS,
    DEFAULTS,
    get: defaultCtrl.get,
    set: defaultCtrl.set,
    subscribe: defaultCtrl.subscribe,
    isPinned: defaultCtrl.isPinned,
    setPinned: defaultCtrl.setPinned,
    hasURLParams: search => (search !== undefined ? hasURLParams(search) : defaultCtrl.hasURLParams()),
    hasStored: storage => (storage !== undefined ? hasStored(storage) : defaultCtrl.hasStored()),
    mountBar: el => mountBar(defaultCtrl, el),
    createController,
    sanitizeContext,
    parseSearch,
    toURL,
    resolveDate,
    doy,
    meridianFromLon,
    localClockMinutes,
    ephemeris,
    solarInfo,
    computePreset,
    fmtDateShort,
  };
}));

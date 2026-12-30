// The Bench: one place, one time and one output mode that pieces share across tabs.
// A context is { place, lat, lon, tz, at, output }: at is one instant (ISO string, or null for live now)
// and tz is the IANA zone whose clock shows it. Every clock time is read through that zone's real
// offset on that day, so daylight saving and zones far from their longitude come out right.
// Pages load ../shared/solar.js before this file; Node tests get it with require().
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.LabBench = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const Solar = root.Solar || (typeof require === 'function' ? require('./solar.js') : null);
  const STORAGE_KEY = 'creative-lab-bench';
  const CHANNEL_NAME = 'creative-lab-bench';
  const OUTPUT_MODES = ['screen', 'print', 'plot'];
  const OUTPUT_LABELS = { screen: 'Screen', print: 'Print', plot: 'Plot' };
  const LAB_START_ISO = '2026-11-18T10:20:07.000Z';
  const RAD = Math.PI / 180, DEG = 180 / Math.PI;
  const DAY = 86400000;
  const toMinute = ms => Math.round(ms / 60000) * 60000;

  // Places with a known zone: the Bench's presets first, then the other pieces' presets
  const PLACES = [
    { place: 'Szczecin', lat: 53.43, lon: 14.55, tz: 'Europe/Warsaw' },
    { place: 'Warsaw', lat: 52.23, lon: 21.01, tz: 'Europe/Warsaw' },
    { place: 'London', lat: 51.51, lon: -0.13, tz: 'Europe/London' },
    { place: 'New York', lat: 40.71, lon: -74.01, tz: 'America/New_York' },
    { place: 'Tokyo', lat: 35.68, lon: 139.65, tz: 'Asia/Tokyo' },
    { place: 'Reykjavik', lat: 64.15, lon: -21.94, tz: 'Atlantic/Reykjavik' },
    { place: 'Sydney', lat: -33.87, lon: 151.21, tz: 'Australia/Sydney' },
  ];
  const MORE_PLACES = [
    { place: 'Paris', lat: 48.86, lon: 2.35, tz: 'Europe/Paris' },
    { place: 'Barcelona', lat: 41.39, lon: 2.16, tz: 'Europe/Madrid' },
    { place: 'Venice', lat: 45.44, lon: 12.34, tz: 'Europe/Rome' },
    { place: 'Quito', lat: -0.18, lon: -78.47, tz: 'America/Guayaquil' },
    { place: 'Cape Town', lat: -33.92, lon: 18.42, tz: 'Africa/Johannesburg' },
  ];

  // Date presets keep the time of day; time presets keep the date
  const PRESETS = [
    { id: 'now', label: 'Now' },
    { id: 'march-equinox', label: 'March equinox' },
    { id: 'june-solstice', label: 'June solstice' },
    { id: 'december-solstice', label: 'December solstice' },
    { id: 'solar-noon', label: 'Solar noon' },
    { id: 'blue-hour', label: 'Blue hour' },
    { id: 'lab-start', label: 'Lab day 1' },
  ];
  const PRESET_DATES = { 'march-equinox': [3, 20], 'june-solstice': [6, 21], 'december-solstice': [12, 21] };

  const DEFAULTS = Object.freeze({ place: 'Szczecin', lat: 53.43, lon: 14.55, tz: 'Europe/Warsaw', at: null, output: 'screen' });

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const hasTemporal = () => typeof Temporal !== 'undefined' && Boolean(Temporal.ZonedDateTime);

  function validTz(tz) {
    if (typeof tz !== 'string' || !tz.trim()) return null;
    try {
      return new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() }).resolvedOptions().timeZone;
    } catch {
      return null;
    }
  }

  function browserTz() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; }
  }

  /* ---------- Zones: an instant <-> the clock on a wall at the place ---------- */
  // Minutes the zone's clock is ahead of UTC at that instant (ms)
  function offsetMinutes(tz, ms) {
    if (hasTemporal()) return Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(tz).offsetNanoseconds / 6e10;
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
    }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    return Math.round((Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(ms / 60000) * 60000) / 60000);
  }

  // { year, month, day, hour, minute, doy, mins (clock minutes after midnight, with seconds), offset }
  function zonedParts(ms, tz) {
    const offset = offsetMinutes(tz, ms);
    const w = new Date(ms + offset * 60000);
    const year = w.getUTCFullYear(), month = w.getUTCMonth() + 1, day = w.getUTCDate();
    return {
      year, month, day, hour: w.getUTCHours(), minute: w.getUTCMinutes(),
      doy: Math.round((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 0)) / DAY),
      mins: w.getUTCHours() * 60 + w.getUTCMinutes() + w.getUTCSeconds() / 60,
      offset,
    };
  }

  // The instant (ms) a wall clock in tz shows year-month-day hour:minute. A time skipped by a clock change
  // moves on by the gap and a repeated one takes the earlier pass, like Temporal's 'compatible'
  function zonedToInstant({ year, month, day, hour = 0, minute = 0 }, tz) {
    const wall = Date.UTC(year, month - 1, day, hour, minute);
    const d = new Date(wall);
    if (hasTemporal()) {
      return Temporal.ZonedDateTime.from({
        timeZone: tz, year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes(),
      }, { disambiguation: 'compatible' }).epochMilliseconds;
    }
    const before = offsetMinutes(tz, wall - DAY), after = offsetMinutes(tz, wall + DAY);
    const fits = [...new Set([before, after])].map(o => wall - o * 60000).filter(t => offsetMinutes(tz, t) * 60000 === wall - t);
    return fits.length ? Math.min(...fits) : wall - before * 60000;
  }

  // A zone that keeps whole hours from the longitude, for places with no known zone. Etc/GMT signs are inverted
  function longitudeZone(lon) {
    const n = clamp(Math.round((Number(lon) || 0) / 15), -12, 12);
    return n === 0 ? 'Etc/GMT' : `Etc/GMT${n > 0 ? '-' : '+'}${Math.abs(n)}`;
  }
  const isFixedZone = tz => /^Etc\/GMT/.test(tz);

  function fmtOffset(min) {
    const a = Math.abs(Math.round(min)), h = Math.floor(a / 60), m = a % 60;
    return `UTC${min < 0 ? '−' : '+'}${h}${m ? ':' + String(m).padStart(2, '0') : ''}`;
  }

  // "Europe/Warsaw · UTC+1", or "UTC+1 · by longitude" for a fixed zone
  function zoneLabel(tz, ms) {
    const off = fmtOffset(offsetMinutes(tz, ms));
    return isFixedZone(tz) ? `${off} · fixed, no daylight saving` : `${tz.replace(/_/g, ' ')} · ${off}`;
  }

  // The zone's offset outside daylight saving that year (the smaller of January's and July's)
  function standardOffset(tz, ms) {
    const y = new Date(ms).getUTCFullYear();
    return Math.min(offsetMinutes(tz, Date.UTC(y, 0, 1)), offsetMinutes(tz, Date.UTC(y, 6, 1)));
  }

  function knownZone(lat, lon) {
    const near = [...PLACES, ...MORE_PLACES].find(p => Math.abs(p.lat - lat) < 0.5 && Math.abs(p.lon - lon) < 0.5);
    return near ? near.tz : null;
  }

  // The zone for a place that arrived without one: a known place's, the previous place's when this one is
  // close by, or whole hours from the longitude
  function guessZone(lat, lon, prev) {
    const known = knownZone(lat, lon);
    if (known) return known;
    if (prev && validTz(prev.tz) && Math.abs(prev.lat - lat) < 2 && Math.abs(prev.lon - lon) < 2) return prev.tz;
    return longitudeZone(lon);
  }

  // A country's zone (ISO code from a place search) where the browser lists them (Intl.Locale time zones);
  // in a country with several, the one nearest the longitude. null when the browser can't say
  function zoneForCountry(cc, lon, ms) {
    if (typeof cc !== 'string' || !/^[a-z]{2}$/i.test(cc) || typeof Intl.Locale !== 'function') return null;
    try {
      const loc = new Intl.Locale('und-' + cc.toUpperCase());
      const zones = (typeof loc.getTimeZones === 'function' ? loc.getTimeZones() : loc.timeZones) || [];
      if (!zones.length) return null;
      const t = ms ?? Date.now();
      return zones.reduce((a, z) => Math.abs(offsetMinutes(z, t) - lon * 4) < Math.abs(offsetMinutes(a, t) - lon * 4) ? z : a);
    } catch {
      return null;
    }
  }

  /* ---------- Context: sanitize, store, share ---------- */
  function sanitizeAt(at) {
    if (at === null || at === undefined || at === '') return null;
    const d = at instanceof Date ? at : new Date(String(at));
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }

  // raw over base: missing or broken fields keep base's. A place that moves without a zone gets one guessed
  // for it rather than keeping base's, so a city found by search does not tell the time of the last one
  function sanitizeContext(raw, base) {
    const fallback = base || DEFAULTS;
    const src = isPlainObject(raw) ? raw : {};
    const num = v => (typeof v === 'string' && v.trim() === '') ? NaN : Number(v);
    const latRaw = num(src.lat), lonRaw = num(src.lon);
    const lat = Number.isFinite(latRaw) ? Math.round(clamp(latRaw, -85, 85) * 10000) / 10000 : fallback.lat;
    const lon = Number.isFinite(lonRaw) ? Math.round(clamp(lonRaw, -180, 180) * 10000) / 10000 : fallback.lon;
    let place = fallback.place;
    if (typeof src.place === 'string' && src.place.trim()) place = src.place.trim().slice(0, 60);
    const moved = Math.abs(lat - fallback.lat) > 0.01 || Math.abs(lon - fallback.lon) > 0.01;
    const tz = validTz(src.tz) || (moved ? guessZone(lat, lon, fallback) : validTz(fallback.tz)) || DEFAULTS.tz;
    const at = Object.prototype.hasOwnProperty.call(src, 'at') ? sanitizeAt(src.at) : fallback.at;
    const output = OUTPUT_MODES.includes(src.output) ? src.output : fallback.output;
    return { place, lat, lon, tz, at, output };
  }

  const sameContext = (a, b) => ['place', 'lat', 'lon', 'tz', 'at', 'output'].every(k => a[k] === b[k]);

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

  // Writes the context over what is stored, so fields a later version adds survive
  function writeStorage(ctx, storage) {
    const st = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!st) return false;
    try {
      const { place, lat, lon, tz, at, output } = ctx;
      st.setItem(STORAGE_KEY, JSON.stringify(Object.assign({}, readRawStorage(st) || {}, { place, lat, lon, tz, at, output })));
      return true;
    } catch {
      return false;
    }
  }

  const URL_KEYS = ['lat', 'lon', 'place', 'at', 'output', 'tz'];
  function parseSearch(search) {
    const q = typeof search === 'string' ? search : (typeof location !== 'undefined' ? location.search : '');
    if (!q || q === '?') return null;
    const params = new URLSearchParams(q.startsWith('?') ? q.slice(1) : q);
    const out = {};
    for (const k of URL_KEYS) if (params.has(k) && params.get(k).trim() !== '') out[k] = params.get(k);
    return Object.keys(out).length ? out : null;
  }
  const hasURLParams = search => parseSearch(search) !== null;
  const hasStored = storage => readRawStorage(storage) !== null;

  // A link that opens the context. A live context's link says at=now, so it opens live even where a
  // set time is stored (any value that isn't a date reads as live)
  function toURL(baseUrl, ctx) {
    const c = sanitizeContext(ctx);
    const params = new URLSearchParams({
      lat: c.lat.toFixed(4).replace(/\.?0+$/, ''),
      lon: c.lon.toFixed(4).replace(/\.?0+$/, ''),
      place: c.place,
      tz: c.tz,
      output: c.output,
      at: c.at || 'now',
    });
    const base = String(baseUrl || '');
    return `${base}${base.includes('?') ? '&' : '?'}${params}`;
  }

  function resolveDate(ctx, now) {
    if (ctx && ctx.at) {
      const d = new Date(ctx.at);
      if (Number.isFinite(d.getTime())) return d;
    }
    return now instanceof Date ? new Date(now.getTime()) : new Date();
  }

  /* ---------- The sun at the context (shared/solar.js) ---------- */
  function needSolar() {
    if (!Solar) throw new Error('The Bench needs ../shared/solar.js loaded before it');
    return Solar;
  }

  // Solar.solarPos at the instant, on the zone's clock: alt, az, declDeg, eot, solarMins, clockMins…
  function sunAt(ctx, ms) {
    const p = zonedParts(ms, ctx.tz);
    return needSolar().solarPos(ctx.lat, ctx.lon, p.offset / 4, p.doy, p.mins);
  }

  // Sunrise, solar noon and sunset (instants in ms, or null) on the context's local date
  function sunDay(ctx, ms) {
    const p = zonedParts(ms, ctx.tz);
    const midnight = Date.UTC(p.year, p.month - 1, p.day);
    const off = offsetMinutes(ctx.tz, midnight + (12 * 60 - p.offset) * 60000);
    const t = needSolar().sunTimes(ctx.lat, ctx.lon, off / 4, p.doy);
    const at = m => (m === null ? null : midnight + Math.round((m - off) * 60000));
    return { rise: at(t.rise), noon: at(t.noon), set: at(t.set), length: t.length, polar: t.polar };
  }

  // The instant for a preset: an ISO string, null for live now, or undefined when the sun never gets there that day
  function computePreset(id, ctx, now) {
    const c = sanitizeContext(ctx);
    const cur = resolveDate(c, now).getTime();
    const p = zonedParts(cur, c.tz);
    if (id === 'now') return null;
    if (id === 'lab-start') return LAB_START_ISO;
    if (PRESET_DATES[id]) {
      const [month, day] = PRESET_DATES[id];
      return new Date(zonedToInstant({ year: p.year, month, day, hour: p.hour, minute: p.minute }, c.tz)).toISOString();
    }
    if (id === 'solar-noon') return new Date(toMinute(sunDay(c, cur).noon)).toISOString();
    if (id === 'blue-hour') {
      // Evening blue hour starts when the sun sinks to 4° below the horizon
      const { decl, eot } = needSolar().ephemeris(p.doy), phi = c.lat * RAD;
      const cosH = (Math.sin(-4 * RAD) - Math.sin(phi) * Math.sin(decl)) / (Math.cos(phi) * Math.cos(decl));
      if (!(cosH > -1 && cosH < 1)) return undefined;
      const midnight = Date.UTC(p.year, p.month - 1, p.day);
      const off = offsetMinutes(c.tz, midnight + (18 * 60 - p.offset) * 60000);
      const clockMins = 720 - 4 * (c.lon - off / 4) - eot + Math.acos(cosH) * DEG * 4;
      return new Date(toMinute(midnight + (clockMins - off) * 60000)).toISOString();
    }
    return c.at;
  }

  function fmtDateShort(date, tz) {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: validTz(tz) || DEFAULTS.tz, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
    }).format(date instanceof Date ? date : new Date(date));
  }

  /* ---------- Pieces with their own clock hand their place and time to the Bench and back ---------- */
  // For a piece that keeps a clock offset from UTC (Paper Sundial: zone meridian + DST): the zone's
  // standard meridian, whether daylight saving is on, the day of the year and the clock time
  function toClock(ctx, now) {
    const ms = resolveDate(ctx, now).getTime(), p = zonedParts(ms, ctx.tz), std = standardOffset(ctx.tz, ms);
    return { doy: p.doy, mins: Math.floor(p.mins), mer: std / 4, dst: p.offset > std, offset: p.offset };
  }

  // The context for that piece's place and clock: offset is minutes ahead of UTC. The year stays the Bench's.
  // The zone stays the Bench's when its clock shows the same time then; otherwise a known zone that does,
  // or a fixed offset, so the bar reads what the piece shows
  function fromClock({ place, lat, lon, doy, mins, offset }, ctx, now) {
    const year = zonedParts(resolveDate(ctx, now).getTime(), ctx.tz).year;
    const ms = toMinute(Date.UTC(year, 0, doy) + (mins - offset) * 60000);
    const moved = Math.abs(lat - ctx.lat) > 0.01 || Math.abs(lon - ctx.lon) > 0.01;
    const tz = [moved ? null : ctx.tz, knownZone(lat, lon), browserTz()]
      .find(z => z && validTz(z) && offsetMinutes(z, ms) === Math.round(offset)) || longitudeZone(offset / 4);
    return { place, lat, lon, tz, at: new Date(ms).toISOString() };
  }

  // For a piece that works in local solar time (Shadow Plotter): the day of the year and the solar hour
  function toSolar(ctx, now) {
    const ms = resolveDate(ctx, now).getTime();
    return { doy: zonedParts(ms, ctx.tz).doy, hour: sunAt(ctx, ms).solarMins / 60 };
  }

  // The context for that piece's place, day and solar hour. With no hour, the Bench keeps its time of day
  function fromSolar({ place, lat, lon, doy, hour }, ctx, now) {
    const moved = Math.abs(lat - ctx.lat) > 0.01 || Math.abs(lon - ctx.lon) > 0.01;
    const tz = moved ? guessZone(lat, lon, ctx) : ctx.tz;
    const cur = zonedParts(resolveDate(ctx, now).getTime(), ctx.tz);
    let ms;
    if (hour === null || hour === undefined) {
      const d = new Date(Date.UTC(cur.year, 0, doy));
      ms = zonedToInstant({ year: cur.year, month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: cur.hour, minute: cur.minute }, tz);
    } else {
      const { eot } = needSolar().ephemeris(doy);
      ms = toMinute(Date.UTC(cur.year, 0, doy) + (hour * 60 - 4 * lon - eot) * 60000);
    }
    return { place, lat, lon, tz, at: new Date(ms).toISOString() };
  }

  /* ---------- Cross-tab bus and pin ---------- */
  // Every tab holds its own context: what its page shows, and what its bar reads. set() shares it with the
  // other tabs (BroadcastChannel and localStorage) unless the tab is pinned or the change is { local: true }.
  // A pinned tab keeps the newest shared context aside and takes it on unpin
  function createController(opts) {
    const o = opts || {};
    const storage = o.storage !== undefined ? o.storage : (typeof localStorage !== 'undefined' ? localStorage : null);
    const tabId = Math.random().toString(36).slice(2, 10);
    let pinned = false;
    let pendingRemote = null;
    const listeners = new Set();

    let state = sanitizeContext(readRawStorage(storage), DEFAULTS);
    const urlRaw = parseSearch(o.search);
    if (urlRaw) state = sanitizeContext(urlRaw, state);

    let channel = null;
    if (typeof o.createChannel === 'function') channel = o.createChannel(CHANNEL_NAME);
    else if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
      try { channel = new BroadcastChannel(CHANNEL_NAME); } catch { channel = null; }
    }

    function notify(meta) {
      const ctx = get();
      for (const fn of Array.from(listeners)) {
        try { fn(ctx, meta); } catch {}
      }
    }

    function handleIncoming(raw, senderId) {
      if (senderId && senderId === tabId) return;
      const next = sanitizeContext(raw, state);
      if (pinned) { pendingRemote = next; return; }
      if (sameContext(next, state)) return; // the same change arrives by channel and by storage
      state = next;
      notify({ source: 'remote' });
    }

    if (channel) {
      channel.onmessage = ev => {
        const msg = ev && ev.data;
        if (isPlainObject(msg) && isPlainObject(msg.ctx)) handleIncoming(msg.ctx, msg.tabId);
      };
    }
    if (o.storage === undefined && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('storage', ev => {
        if (ev.key !== STORAGE_KEY || !ev.newValue) return;
        try {
          const parsed = JSON.parse(ev.newValue);
          if (isPlainObject(parsed)) handleIncoming(parsed, null);
        } catch {}
      });
    }

    function get() { return Object.assign({}, state); }

    // meta.source names who changed it (listeners skip their own); meta.local keeps it in this tab
    function set(patch, meta) {
      const m = meta || {};
      const next = sanitizeContext(patch, state);
      if (sameContext(next, state)) return get();
      state = next;
      if (!pinned && !m.local) {
        writeStorage(state, storage);
        if (channel && typeof channel.postMessage === 'function') {
          try { channel.postMessage({ tabId, ctx: state }); } catch {}
        }
      }
      notify({ source: m.source || 'local' });
      return get();
    }

    function setPinned(val) {
      const next = Boolean(val);
      if (next === pinned) return pinned;
      pinned = next;
      if (!pinned && pendingRemote) {
        const remote = pendingRemote;
        pendingRemote = null;
        if (!sameContext(remote, state)) {
          state = remote;
          notify({ source: 'unpin' });
        }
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
      get, set, subscribe, setPinned, handleIncoming, close,
      isPinned: () => pinned,
      hasURLParams: () => hasURLParams(o.search),
      hasStored: () => hasStored(storage),
    };
  }

  /* ---------- The bar a piece mounts with <script src="../shared/bench.js" data-bench-bar> ---------- */
  function injectBarStyles() {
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
      .lab-bench-bar .lb-info { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; flex: 1 1 220px; min-width: 0; }
      .lab-bench-bar .lb-place { font-weight: 700; }
      .lab-bench-bar .lb-meta { color: var(--dim, #57544f); }
      .lab-bench-bar .lb-acts { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
      .lab-bench-bar button {
        min-block-size: 44px; padding: 8px 12px; font: 700 11px var(--mono, monospace);
        letter-spacing: .08em; text-transform: uppercase;
        border: 2px solid var(--line, #111); background: none; color: var(--fg, #111); cursor: pointer;
      }
      .lab-bench-bar button[aria-pressed="true"] { background: var(--fg, #111); color: var(--bg, #e9e6df); border-color: var(--fg, #111); }
      @media print { .lab-bench-bar { display: none !important; } }
    `;
    document.head.appendChild(style);
  }

  function resolveBenchHref() {
    const script = document.querySelector('script[src*="shared/bench.js"]');
    const src = script ? script.getAttribute('src') || '' : '';
    return src.startsWith('./') || src.startsWith('shared/') ? 'bench/' : '../bench/';
  }

  function mountBar(ctrl, targetEl) {
    if (typeof document === 'undefined') return null;
    const existing = document.querySelector('.lab-bench-bar');
    if (existing) return existing;
    injectBarStyles();

    const el = (tag, cls, text) => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text) e.textContent = text;
      return e;
    };
    const bar = el('aside', 'lab-bench-bar');
    bar.setAttribute('aria-label', 'The Bench: shared place and time');
    const link = el('a', 'lb-link', 'Bench');
    link.href = resolveBenchHref();
    const info = el('div', 'lb-info');
    const placeEl = el('span', 'lb-place'), metaEl = el('span', 'lb-meta');
    info.append(placeEl, metaEl);
    const acts = el('div', 'lb-acts');
    const button = (text, title, onclick) => {
      const b = el('button', '', text);
      b.type = 'button';
      b.title = title;
      b.onclick = onclick;
      return b;
    };
    const outBtn = button('', 'Switch the output mode', () => {
      const cur = ctrl.get().output;
      ctrl.set({ output: OUTPUT_MODES[(OUTPUT_MODES.indexOf(cur) + 1) % OUTPUT_MODES.length] }, { source: 'bar' });
    });
    const nowBtn = button('Now', 'Set the time to live now', () => ctrl.set({ at: null }, { source: 'bar' }));
    // The label stays "Pin": aria-pressed says whether it is on
    const pinBtn = button('Pin', 'Keep this tab as it is while other tabs change the Bench', () => {
      ctrl.setPinned(!ctrl.isPinned());
      renderBar();
    });
    acts.append(outBtn, nowBtn, pinBtn);
    bar.append(link, info, acts);

    function renderBar() {
      const c = ctrl.get();
      const latS = `${Math.abs(c.lat).toFixed(2)}°${c.lat >= 0 ? 'N' : 'S'}`;
      const lonS = `${Math.abs(c.lon).toFixed(2)}°${c.lon >= 0 ? 'E' : 'W'}`;
      const when = fmtDateShort(resolveDate(c), c.tz);
      placeEl.textContent = `${c.place} (${latS}, ${lonS})`;
      metaEl.textContent = `${c.at ? when : `Live · ${when}`} · ${OUTPUT_LABELS[c.output] || c.output}`;
      outBtn.textContent = `Out: ${OUTPUT_LABELS[c.output] || c.output}`;
      pinBtn.setAttribute('aria-pressed', String(ctrl.isPinned()));
    }
    renderBar();
    ctrl.subscribe(renderBar);
    // Live time keeps moving
    setInterval(() => { if (!ctrl.get().at && document.visibilityState !== 'hidden') renderBar(); }, 30000);

    if (targetEl && targetEl.parentNode) targetEl.parentNode.insertBefore(bar, targetEl);
    else {
      const main = document.querySelector('main');
      if (main && main.parentNode) main.parentNode.insertBefore(bar, main);
      else if (document.body) document.body.prepend(bar);
    }
    return bar;
  }

  const defaultCtrl = createController();

  if (typeof document !== 'undefined' && document.querySelector('script[src*="shared/bench.js"][data-bench-bar]')) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mountBar(defaultCtrl));
    else mountBar(defaultCtrl);
  }

  return {
    STORAGE_KEY, CHANNEL_NAME, OUTPUT_MODES, PRESETS, PLACES, DEFAULTS,
    get: defaultCtrl.get,
    set: defaultCtrl.set,
    subscribe: defaultCtrl.subscribe,
    isPinned: defaultCtrl.isPinned,
    setPinned: defaultCtrl.setPinned,
    hasURLParams: search => (search !== undefined ? hasURLParams(search) : defaultCtrl.hasURLParams()),
    hasStored: storage => (storage !== undefined ? hasStored(storage) : defaultCtrl.hasStored()),
    mountBar: el => mountBar(defaultCtrl, el),
    createController, sanitizeContext, parseSearch, toURL, resolveDate,
    validTz, browserTz, offsetMinutes, zonedParts, zonedToInstant, longitudeZone, isFixedZone, fmtOffset, zoneLabel,
    standardOffset, knownZone, guessZone, zoneForCountry,
    sunAt, sunDay, computePreset, fmtDateShort,
    toClock, fromClock, toSolar, fromSolar,
  };
}));

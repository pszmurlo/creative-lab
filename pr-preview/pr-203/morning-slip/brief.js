// The daily brief behind Morning Slip's two views: the printed slip and the full-screen Screen.
// Gathers weather, Daily Page tasks, Tap Log habits and the prompt from this browser; the shared hour
// comes from ../shared-hour/hours.js (load it first). Everything lives on window.Brief.
(() => {
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  };
  const pad2 = n => String(n).padStart(2, '0');
  const hhmm = m => `${pad2(Math.floor(((m % 1440) + 1440) % 1440 / 60))}:${pad2(((m % 60) + 60) % 60)}`;
  const dur = m => m >= 60 ? `${Math.floor(m / 60)}h ${pad2(m % 60)}m` : `${m}m`;
  const dayKey = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const lang = navigator.language || 'en-GB';

  /* ---------- Place: one weather city for both views, kept in 'morning-slip'.place ---------- */
  // Always read and merged fresh, so the slip's paper settings and a city set in the other view never clobber each other
  const getPlace = () => store.get('morning-slip', {})?.place || null;
  const setPlace = place => store.set('morning-slip', { ...store.get('morning-slip', {}), place });
  // The browser's time zone as a city name (Europe/Warsaw -> Warsaw); '' for UTC and the like
  const zoneCity = () => { const c = Intl.DateTimeFormat().resolvedOptions().timeZone.split('/').pop().replace(/_/g, ' '); return c === 'UTC' ? '' : c; };
  // { name, lat, lon, country } or null when the city isn't found; throws when the service can't be reached
  async function lookupCity(q) {
    const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const h = (await res.json()).results?.[0];
    return h ? { name: h.name, lat: h.latitude, lon: h.longitude, country: h.country || '' } : null;
  }

  /* ---------- Weather (Open-Meteo): today's range for the slip, the current reading for the Screen ---------- */
  // WMO weather codes -> words and an icon kind
  function sky(code) {
    if (code === 0) return ['Clear', 'sun']; if (code <= 2) return ['Partly cloudy', 'part']; if (code === 3) return ['Overcast', 'cloud'];
    if (code <= 48) return ['Fog', 'fog']; if (code <= 57) return ['Drizzle', 'rain']; if (code <= 67) return ['Rain', 'rain'];
    if (code <= 77) return ['Snow', 'snow']; if (code <= 82) return ['Showers', 'rain']; if (code <= 86) return ['Snow showers', 'snow'];
    return ['Thunderstorm', 'storm'];
  }
  async function fetchWeather(p) {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code,sunrise,sunset&hourly=temperature_2m&timezone=auto&forecast_days=1`;
    const j = await (await fetch(u, { signal: AbortSignal.timeout(8000) })).json();
    if (!j.daily) throw new Error(j.reason || 'no forecast');
    return { min: j.daily.temperature_2m_min[0], max: j.daily.temperature_2m_max[0], rain: j.daily.precipitation_probability_max[0], code: j.daily.weather_code[0],
             rise: j.daily.sunrise[0].slice(11), set: j.daily.sunset[0].slice(11), hourly: j.hourly.temperature_2m,
             now: j.current?.temperature_2m, nowCode: j.current?.weather_code };
  }
  // Plain words, never a raw "Failed to fetch"; kept under ~40 characters to fit one line on a 58 mm slip
  const weatherErrText = e => `Weather unavailable (${e.name === 'TimeoutError' ? 'timed out' : e instanceof TypeError || !navigator.onLine ? 'offline' : 'no forecast'})`;
  // One forecast per place and day, shared by both views: { key, weather, err, at, pending }.
  // Repaints reuse it (or wait on the fetch already running) instead of asking Open-Meteo again.
  // retry: a failed forecast is fetched again (false: keep the error, for repaints from another tab's writes).
  // maxAge: refetch a good forecast older than this (the Screen's "now" reading); a failed refetch keeps the last good one.
  let wx = null;
  function forecast(place, { retry = true, maxAge = Infinity } = {}) {
    const key = `${place.lat},${place.lon},${dayKey(new Date())}`;
    if (wx && wx.key === key && (wx.pending || (wx.weather && Date.now() - wx.at < maxAge) || (!wx.weather && !retry))) return wx;
    const last = wx && wx.key === key ? wx : null;
    const entry = { key, weather: last?.weather || null, err: '', at: last?.at || 0, pending: null };
    entry.pending = fetchWeather(place)
      .then(w => { entry.weather = w; entry.at = Date.now(); }, e => { entry.err = weatherErrText(e); })
      .finally(() => { entry.pending = null; });
    return wx = entry;
  }

  /* ---------- Tasks: today's page in Daily Page ---------- */
  // [{ id, text, done }]; id is null on a task without one (only toggleable tasks have it)
  function tasks() {
    const list = store.get('daily-page', {})?.days?.[dayKey(new Date())]?.tasks;
    if (!Array.isArray(list)) return [];
    return list.filter(t => t && typeof t.text === 'string' && t.text.trim())
      .map(t => ({ id: typeof t.id === 'string' ? t.id : null, text: t.text.trim(), done: t.done === true }));
  }
  // The Screen is a second writer of 'daily-page'. Read, flip and write in one go, straight from storage and never
  // from a cached copy, so nothing another tab wrote is lost; Daily Page keeps a note still being typed when it hears of it
  function toggleTask(id) {
    const dp = store.get('daily-page', {});
    const t = dp?.days?.[dayKey(new Date())]?.tasks?.find?.(x => x && x.id === id);
    if (!t) return false;
    t.done = !t.done;
    return store.set('daily-page', dp);
  }

  /* ---------- Habits: Tap Log's stickers ---------- */
  // [{ slug, name, today (taps today), week (7 days to today, logged or not), streak (days in a row, today or up to yesterday) }]
  function habits() {
    const log = store.get('tap-log', []), tags = store.get('tap-tags', {});
    if (!tags || typeof tags !== 'object') return [];
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const todayKey = dayKey(today);
    return Object.entries(tags).map(([slug, t]) => {
      const days = new Map();
      for (const x of Array.isArray(log) ? log : []) if (x && x.t === slug) { const k = dayKey(new Date(x.ts)); days.set(k, (days.get(k) || 0) + 1); }
      const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(today); d.setDate(d.getDate() - 6 + i); return days.has(dayKey(d)); });
      let streak = 0; const d = new Date(today); if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
      while (days.has(dayKey(d))) { streak++; d.setDate(d.getDate() - 1); }
      return { slug, name: typeof t?.n === 'string' && t.n ? t.n : slug, today: days.get(todayKey) || 0, week, streak };
    });
  }
  // Log a tap now, like scanning the sticker; a second tap within 10 s is the same tap
  function logHabit(slug) {
    const all = store.get('tap-log', []), list = Array.isArray(all) ? all : [], last = list.at(-1);
    if (last && last.t === slug && Date.now() - last.ts < 10000) return false;
    list.push({ t: slug, ts: Date.now() });
    return store.set('tap-log', list);
  }

  /* ---------- Prompt of the day (original prompts) ---------- */
  const PROMPTS = [
    'Draw your street from memory, then check it on a map.', 'Make a poster using only the letters in your name.', 'Photograph ten things that are the same red.',
    'Write a six-word story about your commute.', 'Build something that fits in a matchbox.', 'Sketch the view from your window in one continuous line.',
    'Record thirty seconds of the quietest place you pass.', 'Design a stamp for your neighbourhood.', 'Turn today\'s weather into a pattern.',
    'Make a map of your desk.', 'Rename every colour in a photo you took.', 'Collect five textures and make a rubbing of each.',
    'Write the instructions for something you do without thinking.', 'Make a loader animation that feels like waiting for coffee.',
    'Draw a building as if it were a face.', 'Cut a shape from paper and photograph its shadow at three times of day.',
    'Compose a tune from the numbers on a receipt.', 'Make a tiny zine with a single sheet of paper.', 'Draw something using only circles.',
    'Find a typeface in the wild and copy one letter by hand.', 'Make a self-portrait from objects in your bag.', 'Plan a walk shaped like a letter.',
    'Make the ugliest possible logo, then fix one thing.', 'Draw your day as a timeline of colours.', 'Write a postcard to your street from the future.',
    'Arrange your books by colour and photograph the gradient.', 'Make a one-minute film with no people in it.', 'Invent a symbol for a feeling that has no word.',
    'Draw a floor plan of a place you lived as a child.', 'Make an ASCII portrait of someone you love.', 'Fold a paper plane, then design its airline.',
    'Photograph a stranger\'s handwriting on a public sign.', 'Make a pattern from today\'s calendar.', 'Build a tiny scene from brick-sized objects.',
    'Draw the same object with your other hand.', 'Make a playlist titled by the street you\'re on.', 'Describe a colour to someone who\'s never seen it.',
    'Design a ticket for an event that will never happen.', 'Draw the sky every hour you\'re awake.', 'Make something you would hang on a fridge.',
  ];
  const promptFor = d => PROMPTS[(Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5) * 7) % PROMPTS.length];

  // Storage keys whose change (from another tab) should redraw the brief
  const KEYS = ['daily-page', 'tap-log', 'tap-tags', 'shared-hour', 'morning-slip'];

  window.Brief = {
    store, pad2, hhmm, dur, dayKey, lang, KEYS,
    getPlace, setPlace, zoneCity, lookupCity,
    sky, forecast, tasks, toggleTask, habits, logHabit, promptFor,
    shared: () => window.sharedHours(),
  };
})();

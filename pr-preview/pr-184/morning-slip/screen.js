// Morning Slip's Screen view (#view=screen): the brief as a full-screen kiosk, formerly Desk Display.
// Needs brief.js. window.ScreenView.start() / stop() are called by the page as the hash switches views;
// nothing here runs (timers, wake lock, night, tap handling) while the slip is showing.
(() => {
  const $ = id => document.getElementById(id);
  const { store, pad2, hhmm, dur, lang } = Brief;
  const root = document.documentElement;

  /* ---------- Settings: their own key, migrated once from Desk Display's ---------- */
  const KEY = 'morning-slip-screen', OLD_KEY = 'desk-display';
  const PANELS = ['weather', 'shared', 'tasks', 'habits'];
  const hour = v => Number.isInteger(+v) && +v >= 0 && +v <= 23 ? +v : undefined;
  // Keep only well-formed values, so an old or hand-edited entry can't break the screen
  function clean(c) {
    c = c && typeof c === 'object' ? c : {};
    const out = {};
    if (c.mode === 'ambient' || c.mode === 'eink') out.mode = c.mode;
    if (hour(c.nightFrom) !== undefined) out.nightFrom = hour(c.nightFrom);
    if (hour(c.nightTo) !== undefined) out.nightTo = hour(c.nightTo);
    if (typeof c.wake === 'boolean') out.wake = c.wake;
    out.panels = {};
    if (c.panels && typeof c.panels === 'object') for (const k of PANELS) if (typeof c.panels[k] === 'boolean') out.panels[k] = c.panels[k];
    return out;
  }
  // The first time this page runs where Desk Display kept settings, copy them over. The old key stays in place
  // (nothing reads it any more), so going back to an older version of the lab still finds them
  let saved = store.get(KEY, null);
  if (!saved) {
    const old = store.get(OLD_KEY, null);
    if (old && typeof old === 'object') { saved = clean(old); store.set(KEY, saved); }
  }
  saved = clean(saved);
  const cfg = Object.assign({ mode: 'ambient', nightFrom: 23, nightTo: 7, wake: true }, saved, {
    panels: Object.assign({ weather: true, shared: true, tasks: true, habits: true }, saved.panels),
  });
  const save = () => store.set(KEY, cfg);

  let active = false;
  const timers = { loop: 0, weather: 0, shift: 0, reveal: 0 };

  /* ---------- Clock and night ---------- */
  let wokeUntil = 0;
  function isNight(d = new Date()) { const h = d.getHours(), f = cfg.nightFrom, t = cfg.nightTo; return f === t ? false : f < t ? h >= f && h < t : h >= f || h < t; }
  function tickClock() {
    const d = new Date();
    $('time').textContent = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    $('date').textContent = new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long' }).format(d);
    root.classList.toggle('night', isNight(d) && Date.now() > wokeUntil);
  }
  // Any tap shows the gear for 4 s (it sits at .72 otherwise). On e-ink this is one repaint each way
  document.addEventListener('pointerdown', () => {
    if (!active) return;
    root.classList.add('reveal'); clearTimeout(timers.reveal); timers.reveal = setTimeout(() => root.classList.remove('reveal'), 4000);
  }, true);
  // The waking tap only reveals the display. preventDefault on pointerdown doesn't cancel the click that follows,
  // and by then night is lifted, so that one click is swallowed too: it can't tick a task or habit you couldn't see
  let swallowClick = false;
  document.addEventListener('pointerdown', e => {
    swallowClick = false;
    if (active && root.classList.contains('night') && !e.target.closest('dialog, #gear')) { wokeUntil = Date.now() + 30000; tickClock(); e.preventDefault(); swallowClick = true; }
  }, true);
  document.addEventListener('click', e => { if (swallowClick) { swallowClick = false; e.preventDefault(); e.stopPropagation(); } }, true);
  document.addEventListener('keydown', () => { swallowClick = false; }, true); // a tap with no click must not eat a later Enter

  /* ---------- Weather: the slip's city, or one guessed from the time zone ---------- */
  async function place() {
    const p = Brief.getPlace();
    if (p) return p;
    const city = Brief.zoneCity(), h = city && await Brief.lookupCity(city);
    if (!h) throw new Error('no city');
    const guess = { name: h.name, lat: h.lat, lon: h.lon };
    Brief.setPlace(guess);
    return guess;
  }
  let weatherSeq = 0;
  async function tickWeather() {
    if (!active || !cfg.panels.weather) return;
    const seq = ++weatherSeq;
    let p, f;
    try { p = await place(); } catch (e) { if (seq === weatherSeq) showWeather(null, null, e.message === 'no city' ? 'Set a city in settings' : 'Weather unavailable'); return; }
    // The "now" reading is refreshed every half hour; a failed refresh keeps showing the last good one
    f = Brief.forecast(p, { maxAge: 25 * 60000 });
    if (f.pending) { if (f.weather) showWeather(p, f.weather); await f.pending; }
    if (seq === weatherSeq) showWeather(p, f.weather, f.err);
  }
  function showWeather(p, w, err) {
    if (!w) { $('w-place').textContent = 'Weather'; $('w-now').textContent = '—'; $('w-sub').textContent = err || ''; return; }
    const [desc] = Brief.sky(w.nowCode ?? w.code);
    $('w-place').textContent = `${p.name === 'Here' ? 'Weather' : p.name} · now`;
    $('w-now').textContent = `${Math.round(w.now ?? w.max)}° ${desc}`;
    $('w-sub').textContent = `Today ${Math.round(w.min)}° / ${Math.round(w.max)}° · rain ${w.rain ?? 0}%`;
  }

  /* ---------- Shared hour ---------- */
  function tickShared() {
    const s = Brief.shared(), big = $('s-big'), sub = $('s-sub');
    big.className = 'big';
    if (!s) { big.textContent = 'Add friends'; sub.innerHTML = 'Set them up in <a href="../shared-hour/">Shared Hour</a>.'; return; }
    if (s.current) {
      big.textContent = s.partial ? `${s.bestCount}/${s.total} awake` : 'Shared now';
      big.className = 'big hot';
      sub.textContent = `${dur(s.left)} left · ${hhmm(s.current[0])}–${hhmm(s.current[1])} · ${s.awakeAt(s.nowMin).join(', ')}`;
    } else if (s.next) {
      big.textContent = `In ${dur(s.wait)}`;
      sub.textContent = `${s.partial ? `${s.bestCount}/${s.total} awake · ` : ''}${hhmm(s.next[0])}–${hhmm(s.next[1])} · ${s.windowNames[s.windows.indexOf(s.next)].join(', ')}`;
    } else {
      big.textContent = 'No overlap';
      sub.textContent = s.names.join(', ');
    }
  }

  /* ---------- Tasks: today's Daily Page tasks, a tappable live checklist ---------- */
  function tickTasks() {
    const tasks = Brief.tasks().filter(t => t.id);
    const box = $('tasks'), countEl = $('t-count');
    if (!tasks.length) {
      countEl.textContent = ''; $('t-edit').hidden = true; // the empty state carries its own link
      if (!box.querySelector('.empty')) box.innerHTML = '<p class="empty">No tasks today. Add them in <a href="../daily/">Daily Page</a>.</p>';
      return;
    }
    countEl.textContent = `${tasks.filter(t => t.done).length}/${tasks.length}`;
    $('t-edit').hidden = false; // Daily Page is off the gallery list: this is the way back to where tasks are written
    const updateBtn = (b, t) => {
      b.setAttribute('aria-pressed', t.done ? 'true' : 'false');
      b.querySelector('.ttext').textContent = t.text;
      b.setAttribute('aria-label', `${t.text}, ${t.done ? 'done' : 'not done'}. Tap to toggle.`);
    };
    // Reconcile in place when the task ids match, so a toggle never drops keyboard focus
    const existing = [...box.querySelectorAll('button.task-btn')];
    if (existing.length === tasks.length && existing.every((el, i) => el.dataset.id === tasks[i].id)) { existing.forEach((b, i) => updateBtn(b, tasks[i])); return; }
    const focusedId = box.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    box.replaceChildren(...tasks.map(t => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'task-btn'; b.dataset.id = t.id;
      b.innerHTML = '<span class="tbox" aria-hidden="true"></span><span class="ttext"></span>';
      updateBtn(b, t);
      b.onclick = () => { Brief.toggleTask(t.id); tickTasks(); };
      return b;
    }));
    if (focusedId) box.querySelector(`button.task-btn[data-id="${CSS.escape(focusedId)}"]`)?.focus({ preventScroll: true });
  }

  /* ---------- Habits: Tap Log's stickers, tap to log ---------- */
  function tickHabits() {
    const list = Brief.habits(), box = $('habits');
    box.classList.toggle('many', list.length > 3);
    if (!list.length) {
      if (!box.querySelector('.empty')) box.innerHTML = '<p class="empty">No habits yet. Make stickers in <a href="../tap/">Tap Log</a>.</p>';
      return;
    }
    const updateBtn = (b, h) => {
      b.querySelector('b').textContent = h.name;
      b.querySelector('small').textContent = h.today ? `${h.today}× today` : 'not yet today';
      b.querySelector('.dots').innerHTML = h.week.map(on => `<i class="${on ? 'on' : ''}"></i>`).join('');
      b.setAttribute('aria-label', `${h.name}: ${h.today} today. Tap to log.`);
    };
    const existing = [...box.querySelectorAll('button.habit')];
    if (existing.length === list.length && existing.every((el, i) => el.dataset.slug === list[i].slug)) { existing.forEach((b, i) => updateBtn(b, list[i])); return; }
    const focusedSlug = box.contains(document.activeElement) ? document.activeElement.dataset.slug : null;
    box.replaceChildren(...list.map(h => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'habit'; b.dataset.slug = h.slug;
      b.innerHTML = '<span><b></b><small></small></span><span class="dots" aria-hidden="true"></span>';
      updateBtn(b, h);
      b.onclick = () => {
        Brief.logHabit(h.slug); tickHabits();
        b.classList.add('logged'); setTimeout(() => b.classList.remove('logged'), 1500);
      };
      return b;
    }));
    if (focusedSlug) box.querySelector(`button.habit[data-slug="${CSS.escape(focusedSlug)}"]`)?.focus({ preventScroll: true });
  }

  /* ---------- Keeping the screen on, burn-in shift, modes ---------- */
  let lock = null;
  async function wake() {
    if (!active || !cfg.wake || !('wakeLock' in navigator) || document.visibilityState !== 'visible') { $('wakestate').textContent = 'wakeLock' in navigator ? '' : '(not supported in this browser)'; return; }
    try { lock = await navigator.wakeLock.request('screen'); $('wakestate').textContent = '(on)'; lock.addEventListener('release', () => { $('wakestate').textContent = '(released)'; }); }
    catch (e) { $('wakestate').textContent = `(${e.message})`; }
  }
  document.addEventListener('visibilitychange', () => { if (active && document.visibilityState === 'visible') { wake(); refresh(); } });
  // Move everything a few pixels now and then so an OLED doesn't burn in (ambient only; e-ink doesn't burn in)
  function shift() {
    if (!active || cfg.mode !== 'ambient') { $('kiosk').style.transform = ''; return; }
    $('kiosk').style.transform = `translate(${Math.round(Math.random() * 12 - 6)}px, ${Math.round(Math.random() * 12 - 6)}px)`;
  }
  // The bar colour follows the screen; it is read from the tokens, so it matches whatever --bg is
  let themeMeta = null;
  function applyCfg() {
    const eink = cfg.mode === 'eink';
    root.classList.toggle('eink', eink);
    if (eink) delete root.dataset.theme; else root.dataset.theme = 'dark';
    if (themeMeta) themeMeta.content = getComputedStyle(root).getPropertyValue('--bg').trim();
    for (const k of PANELS) $(`p-${k}`).hidden = !cfg.panels[k];
  }
  function refresh() { if (!active) return; tickClock(); tickShared(); tickTasks(); tickHabits(); }

  /* ---------- Settings dialog ---------- */
  for (let h = 0; h < 24; h++) { $('nfrom').add(new Option(`${pad2(h)}:00`, h)); $('nto').add(new Option(`${pad2(h)}:00`, h)); }
  $('mode').value = cfg.mode; $('nfrom').value = cfg.nightFrom; $('nto').value = cfg.nightTo; $('wake').checked = cfg.wake;
  document.querySelectorAll('#settings [data-p]').forEach(cb => {
    cb.checked = cfg.panels[cb.dataset.p] !== false;
    cb.onchange = () => { cfg.panels[cb.dataset.p] = cb.checked; save(); applyCfg(); tickWeather(); };
  });
  $('mode').onchange = e => { cfg.mode = e.target.value; save(); applyCfg(); shift(); schedule(); };
  $('nfrom').onchange = e => { cfg.nightFrom = +e.target.value; save(); tickClock(); };
  $('nto').onchange = e => { cfg.nightTo = +e.target.value; save(); tickClock(); };
  $('wake').onchange = e => { cfg.wake = e.target.checked; save(); if (cfg.wake) wake(); else lock?.release(); };
  function setCityStatus(msg, err = false) {
    const el = $('citystatus'), input = $('city');
    el.textContent = msg;
    el.className = 'citystatus' + (err ? ' err' : '');
    input.setAttribute('aria-invalid', err ? 'true' : 'false');
    if (err && msg) input.setAttribute('aria-describedby', 'citystatus');
    else input.removeAttribute('aria-describedby');
  }
  $('gear').onclick = () => { const p = Brief.getPlace(); $('city').value = p && p.name !== 'Here' ? p.name : ''; setCityStatus(''); $('settings').showModal(); };
  $('fs').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
  $('city').addEventListener('input', () => { if ($('city').getAttribute('aria-invalid') === 'true') setCityStatus(''); });
  let cityLookupSeq = 0;
  $('cityform').addEventListener('submit', async e => {
    e.preventDefault();
    const q = $('city').value.trim();
    if (!q) { setCityStatus('Enter a city name to look up.', true); $('city').focus(); return; }
    const seq = ++cityLookupSeq, btn = $('cityset');
    btn.disabled = true;
    setCityStatus(`Looking up ${q}…`);
    try {
      const h = await Brief.lookupCity(q);
      if (seq !== cityLookupSeq) return;
      if (!h) { setCityStatus(`City “${q}” not found. Check the spelling and try again.`, true); $('city').focus(); return; }
      Brief.setPlace({ name: h.name, lat: h.lat, lon: h.lon });
      setCityStatus(`Weather city set to ${h.name}${h.country ? ', ' + h.country : ''}.`);
      tickWeather();
    } catch {
      if (seq !== cityLookupSeq) return;
      const prev = Brief.getPlace()?.name, kept = prev ? ` Keeping ${prev}.` : '';
      setCityStatus(`Couldn't reach the city lookup service.${kept} Check your connection and try again.`, true);
      $('city').focus();
    } finally {
      if (seq === cityLookupSeq) btn.disabled = false;
    }
  });
  // Another tab changed the data (Daily Page, Tap Log, Shared Hour, the city)
  addEventListener('storage', e => {
    if (!active || !Brief.KEYS.includes(e.key)) return;
    refresh();
    if (e.key === 'morning-slip') tickWeather();
  });

  /* ---------- Entering and leaving the view ---------- */
  // Ambient: check every 5 s; e-ink: redraw exactly on the minute, nothing in between
  function schedule() {
    clearTimeout(timers.loop);
    if (!active) return;
    timers.loop = setTimeout(() => { refresh(); schedule(); }, cfg.mode === 'eink' ? 60000 - Date.now() % 60000 + 50 : 5000);
  }
  // Installable and edge to edge only in this view: the manifest opens straight into it, viewport-fit lets it use the notch
  let manifest = null, viewport = document.querySelector('meta[name=viewport]'), viewportWas = viewport.content;
  function start() {
    if (active) return;
    active = true;
    manifest = Object.assign(document.createElement('link'), { rel: 'manifest', href: 'screen.webmanifest' });
    themeMeta = Object.assign(document.createElement('meta'), { name: 'theme-color' });
    document.head.prepend(themeMeta); document.head.append(manifest); // the first theme-color wins over the slip's two
    viewport.content = `${viewportWas},viewport-fit=cover`;
    root.dataset.view = 'screen';
    $('kiosk').hidden = false; $('gear').hidden = false;
    applyCfg(); refresh(); tickWeather(); wake(); schedule();
    timers.weather = setInterval(tickWeather, 30 * 60000);
    timers.shift = setInterval(shift, 3 * 60000);
  }
  function stop() {
    if (!active) return;
    active = false;
    clearTimeout(timers.loop); clearInterval(timers.weather); clearInterval(timers.shift); clearTimeout(timers.reveal);
    lock?.release(); lock = null;
    if ($('settings').open) $('settings').close();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    manifest?.remove(); themeMeta?.remove(); manifest = themeMeta = null;
    viewport.content = viewportWas;
    $('kiosk').hidden = true; $('gear').hidden = true; $('kiosk').style.transform = '';
    root.classList.remove('eink', 'night', 'reveal');
    delete root.dataset.view; delete root.dataset.theme;
  }

  window.ScreenView = { start, stop, get active() { return active; } };
})();

(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const DAY_SECONDS = 40, START = 2, DURATION = 45;
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const date = $('date'), lat = $('lat'), lon = $('lon'), place = $('place');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let portrait, audio, animation, generation = 0;

  function makePortrait(day, latitude, longitude) {
    const [year, month, dayOfMonth] = day.split('-').map(Number);
    const d = new Date(Date.UTC(year, month - 1, dayOfMonth));
    const doy = Math.floor((d - Date.UTC(year, 0, 0)) / 86400000);
    const times = Solar.sunTimes(latitude, longitude, longitude, doy);
    const at = minute => Solar.solarPos(latitude, longitude, longitude, doy, minute);
    return { day, latitude, longitude, times, at };
  }
  const x = minute => 60 + minute / 1440 * 880;
  const y = altitude => 180 - altitude / 90 * 120;
  function clock(minutes) {
    const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }
  function describe(p) {
    const t = p.times;
    const length = Math.round(t.length);
    if (t.polar === 'night') return `Polar night: the sun stays below the sunrise horizon all day. Solar noon is ${clock(t.noon)}, with the sun ${Math.abs(t.noonAlt).toFixed(1)}° ${t.noonAlt < 0 ? 'below' : 'above'} the geometric horizon. A low nocturne replaces the daylight voices.`;
    if (t.polar === 'day') return `Midnight sun: daylight lasts all 24 hours. Solar noon is ${clock(t.noon)}, when the sun reaches ${t.noonAlt.toFixed(1)}° altitude. The breath continues through midnight; only noon is marked by a bell.`;
    return `Sunrise ${clock(t.rise)}, solar noon ${clock(t.noon)}, sunset ${clock(t.set)} in local mean solar time. Daylight lasts ${Math.floor(length / 60)} hours ${length % 60} minutes; the sun reaches ${t.noonAlt.toFixed(1)}° at noon.`;
  }
  function draw(p) {
    const points = Array.from({ length: 241 }, (_, i) => {
      const m = i * 6;
      return [x(m), y(p.at(m).alt)];
    });
    const path = points.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(2)} ${py.toFixed(2)}`).join(' ');
    $('sun-path').setAttribute('d', path);
    $('day-fill').setAttribute('d', `${path} L940 180 L60 180 Z`);
    const marks = p.times.polar ? [p.times.noon] : [p.times.rise, p.times.noon, p.times.set];
    $('milestones').replaceChildren(...marks.map(m => {
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', x(m)); c.setAttribute('cy', y(p.at(m).alt));
      c.setAttribute('r', 6); c.setAttribute('class', 'milestone'); return c;
    }));
    const text = describe(p);
    $('summary').textContent = text;
    $('score-description').textContent = `Solar altitude across a full day, from midnight to midnight. ${text}`;
    const title = place.value === 'custom' ? `${p.latitude.toFixed(2)}°, ${p.longitude.toFixed(2)}°` : place.selectedOptions[0].textContent.split(',')[0];
    const [yy, mm, dd] = p.day.split('-').map(Number);
    $('score-title').textContent = `${title} / ${new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(yy, mm - 1, dd)))}`;
  }

  function tone(ctx, dest, frequency, start, duration, volume, pan = 0, kind = 'bell') {
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(pan, -0.8, 0.8);
    panner.connect(dest);
    const partials = kind === 'bell' ? [[1, 1], [2.01, .22], [3.9, .06]] : [[1, 1], [2, .16]];
    for (const [ratio, weight] of partials) {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = 'sine'; osc.frequency.value = frequency * ratio;
      gain.gain.setValueAtTime(.0001, start);
      gain.gain.exponentialRampToValueAtTime(Math.max(.00011, volume * weight), start + .025);
      gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
      osc.connect(gain); gain.connect(panner); osc.start(start); osc.stop(start + duration + .02);
    }
  }
  function compose(ctx, p, offset = 0) {
    const master = ctx.createGain(); master.gain.value = 1.4; master.connect(ctx.destination);
    const t = p.times;
    // The soft chord is shaped by the actual altitude at 10-minute intervals.
    const pad = ctx.createGain(); pad.connect(master);
    const pitches = [130.81, 196, 261.63];
    for (const [i, frequency] of pitches.entries()) {
      const osc = ctx.createOscillator(), voice = ctx.createGain();
      osc.type = 'sine'; osc.frequency.value = frequency;
      voice.gain.value = [.10, .055, .025][i]; osc.connect(voice); voice.connect(pad);
      osc.start(offset); osc.stop(offset + DURATION);
    }
    pad.gain.setValueAtTime(.0001, offset);
    for (let m = 0; m <= 1440; m += 10) {
      const altitude = p.at(m).alt;
      const light = clamp((altitude + .833) / 65, 0, 1);
      const level = t.polar === 'night' ? .10 : .015 + .52 * Math.pow(light, .7);
      pad.gain.linearRampToValueAtTime(level, offset + START + m / 1440 * DAY_SECONDS);
    }
    pad.gain.linearRampToValueAtTime(.0001, offset + DURATION);
    // Sparse notes leave air around the milestones. Their position is the sun's east component.
    const scale = [0, 2, 4, 7, 9, 12, 14, 16];
    for (let m = 45; m < 1440; m += 90) {
      const pos = p.at(m), light = clamp((pos.alt + .833) / 65, 0, 1);
      if (pos.alt < -.833 && t.polar !== 'night') continue;
      const note = t.polar === 'night' ? 57 + scale[Math.floor(m / 90) % 4] : 60 + scale[Math.round(light * 7)];
      const freq = 440 * Math.pow(2, (note - 69) / 12);
      tone(ctx, master, freq, offset + START + m / 1440 * DAY_SECONDS, 1.5, t.polar === 'night' ? .07 : .045 + light * .025, pos.sE * .7, 'pulse');
    }
    const milestones = t.polar ? [[t.noon, 392]] : [[t.rise, 329.63], [t.noon, 392], [t.set, 293.66]];
    if (t.polar !== 'night') for (const [m, frequency] of milestones) {
      const pos = p.at(m);
      tone(ctx, master, frequency, offset + START + m / 1440 * DAY_SECONDS, 2.7, .1, pos.sE * .6);
    }
    return master;
  }
  function stop(message = 'Stopped · ready to listen again') {
    generation++;
    cancelAnimationFrame(animation);
    if (audio) { audio.close(); audio = null; }
    $('cursor').setAttribute('visibility', 'hidden');
    $('play').textContent = '▶  Listen to this day';
    $('status').textContent = message;
  }
  function update() {
    if (audio) stop();
    if (!date.validity.valid || !date.value || !lat.validity.valid || lat.value === '' || !lon.validity.valid || lon.value === '') {
      $('status').textContent = 'Choose a valid date and coordinates within the ranges shown.';
      $('play').disabled = true;
      return;
    }
    portrait = makePortrait(date.value, Number(lat.value), Number(lon.value));
    draw(portrait); $('play').disabled = false;
    $('status').textContent = 'Ready to listen · sound begins only when you press play';
  }
  function tick(start, current) {
    if (!audio || current !== generation) return;
    const elapsed = audio.currentTime - start;
    if (elapsed >= DURATION) { stop('The day is complete · listen again'); return; }
    if (!reducedMotion.matches) {
      const minute = clamp((elapsed - START) / DAY_SECONDS, 0, 1) * 1440;
      $('cursor').setAttribute('visibility', 'visible');
      $('cursor').setAttribute('transform', `translate(${x(minute)} 0)`);
      $('cursor').querySelector('circle').setAttribute('cy', y(portrait.at(minute).alt));
    }
    animation = requestAnimationFrame(() => tick(start, current));
  }
  $('play').addEventListener('click', async () => {
    if (audio) { stop(); return; }
    const current = ++generation;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) throw new Error('Web Audio is not available in this browser.');
      audio = new Audio();
      await audio.resume();
      if (current !== generation || !audio) return;
      const start = audio.currentTime + .05;
      compose(audio, portrait, start);
      $('play').textContent = '■  Stop listening';
      $('status').textContent = 'Playing the day · 45 seconds';
      tick(start, current);
    } catch (error) {
      stop(`Could not play audio: ${error.message}`);
    }
  });
  place.addEventListener('change', () => {
    if (place.value !== 'custom') [lat.value, lon.value] = place.value.split(',');
    update();
  });
  [lat, lon].forEach(input => input.addEventListener('input', () => { place.value = 'custom'; update(); }));
  date.addEventListener('input', update);
  update();
  window.SolarCanticle = { makePortrait, compose, DURATION };
})();

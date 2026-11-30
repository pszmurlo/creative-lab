const $ = id => document.getElementById(id);
const WR = globalThis.WorldRadio;
const state = {
  lat: 52.2497, lon: 21.0122, name: 'Warsaw Old Town', R: 200,
  sweep: 'we', scale: 'penta', len: 20, mode: 'score',
  character: 'balanced', pace: 72, volume: .62, data: null
};
const world = { sampler: null, listener: { x: 0, y: 0 }, route: [{ x: 0, y: 0 }], scene: null };
const SCALES = {
  penta: { label: 'Pentatonic', steps: [0, 2, 4, 7, 9] },
  minor: { label: 'Minor pentatonic', steps: [0, 3, 5, 7, 10] },
  dorian: { label: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  whole: { label: 'Whole tone', steps: [0, 2, 4, 6, 8, 10] }
};
const SWEEPS = { we: '→ East', sn: '↑ North', ripple: 'Ripple' };
const SWEEP_TITLES = { we: 'West to east', sn: 'South to north', ripple: 'From the centre out' };
const GRID = 64;
const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');

function along(x, y, R, sweep) {
  if (sweep === 'we') return [(x + R) / (2 * R), -y / R];
  if (sweep === 'sn') return [(y + R) / (2 * R), x / R];
  return [Math.hypot(x, y) / (R * Math.SQRT2), Math.cos(Math.atan2(y, x))];
}

function score(data, options) {
  const R = data.R, step = options.len / GRID, scale = SCALES[options.scale].steps;
  const notesTotal = scale.length * 3, maxHeight = Math.max(12, ...data.buildings.map(b => b.h));
  const notes = [];
  for (const building of data.buildings) {
    let start = 1, end = 0, footprint = 0;
    for (const [x, y] of building.rings[0]) {
      const [position] = along(x, y, R, options.sweep);
      start = Math.min(start, position); end = Math.max(end, position);
    }
    const ring = building.rings[0];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) footprint += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
    footprint = Math.abs(footprint / 2);
    if (footprint < 12) continue;
    const height = Math.log(Math.max(3, building.h) / 3) / Math.log(maxHeight / 3);
    const index = Math.round((1 - height) * (notesTotal - 1));
    const midi = 45 + Math.floor(index / scale.length) * 12 + scale[index % scale.length];
    const [, pan] = along(building.cx, building.cy, R, options.sweep);
    const stepIndex = Math.round(Math.max(0, start) * GRID);
    notes.push({
      b: building, s: stepIndex, t: stepIndex * step,
      dur: Math.min(2.4, Math.max(.18, (end - start) * options.len)), midi,
      vel: Math.min(1, .18 + Math.sqrt(footprint) / 60),
      pan: Math.max(-1, Math.min(1, pan))
    });
  }
  const byStep = new Map();
  for (const note of notes) {
    if (!byStep.has(note.s)) byStep.set(note.s, []);
    byStep.get(note.s).push(note);
  }
  const kept = [];
  for (const list of byStep.values()) {
    const pitches = new Map();
    for (const note of list) if (!pitches.has(note.midi) || pitches.get(note.midi).vel < note.vel) pitches.set(note.midi, note);
    kept.push(...[...pitches.values()].sort((a, b) => b.vel - a.vel).slice(0, 4));
  }
  const ticks = new Set();
  for (const road of data.roads) {
    if (!['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'].includes(road.cls)) continue;
    const [a] = along(road.a[0], road.a[1], R, options.sweep);
    const [b] = along(road.b[0], road.b[1], R, options.sweep);
    for (let s = Math.ceil(Math.min(a, b) * GRID); s <= Math.floor(Math.max(a, b) * GRID); s++) if (s % 2 === 0) ticks.add(s);
  }
  const pad = Array.from({ length: GRID }, (_, s) => {
    let green = 0, water = 0;
    for (let i = 0; i < 24; i++) {
      const across = -R + (i + .5) * 2 * R / 24, progress = (s + .5) / GRID;
      let point;
      if (options.sweep === 'we') point = [-R + progress * 2 * R, across];
      else if (options.sweep === 'sn') point = [across, -R + progress * 2 * R];
      else {
        const radius = progress * R * Math.SQRT2, angle = i / 24 * Math.PI * 2;
        point = [radius * Math.cos(angle), radius * Math.sin(angle)];
      }
      const [x, y] = point;
      if (Math.abs(x) > R || Math.abs(y) > R) continue;
      if (data.green.some(rings => WR.pointInPolygon(rings, x, y))) green++;
      else if (data.water.some(rings => WR.pointInPolygon(rings, x, y))) water++;
    }
    return { g: green / 24, w: water / 24 };
  });
  return { notes: kept.sort((a, b) => a.t - b.t), ticks: [...ticks].sort((a, b) => a - b), pad, step, rootMidi: 45 + scale[0] };
}

const hz = midi => 440 * 2 ** ((midi - 69) / 12);

function noiseBuffer(context, seconds, seed = 7) {
  const length = Math.floor(context.sampleRate * seconds), buffer = context.createBuffer(1, length, context.sampleRate);
  const values = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    values[i] = (seed = (seed * 16807) % 2147483647) / 2147483647 * 2 - 1;
    values[i] *= (1 - i / length) ** 2.2;
  }
  return buffer;
}

function reverbIR(context, seconds = 2.6) {
  const length = Math.floor(context.sampleRate * seconds), buffer = context.createBuffer(2, length, context.sampleRate);
  let seed = 7;
  for (let channel = 0; channel < 2; channel++) {
    const values = buffer.getChannelData(channel);
    for (let i = 0; i < length; i++) values[i] = ((seed = (seed * 16807) % 2147483647) / 2147483647 * 2 - 1) * (1 - i / length) ** 2.6;
  }
  return buffer;
}

function normalizeBuffer(buffer) {
  let peak = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) for (const value of buffer.getChannelData(channel)) peak = Math.max(peak, Math.abs(value));
  if (!peak) return buffer;
  const gain = .89 / peak;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const values = buffer.getChannelData(channel);
    for (let i = 0; i < values.length; i++) values[i] *= gain;
  }
  return buffer;
}

async function renderScore(composition, options) {
  const rate = 44100, tail = 3, context = new OfflineAudioContext(2, Math.ceil((options.len + tail) * rate), rate);
  const compressor = context.createDynamicsCompressor();
  compressor.threshold.value = -16; compressor.ratio.value = 4; compressor.connect(context.destination);
  const dry = context.createGain(); dry.gain.value = .8; dry.connect(compressor);
  const verb = context.createConvolver(); verb.buffer = reverbIR(context);
  const wet = context.createGain(); wet.gain.value = .32; verb.connect(wet).connect(compressor);
  const bus = context.createGain(); bus.connect(dry); bus.connect(verb);
  for (const note of composition.notes) {
    const t = note.t, frequency = hz(note.midi), gain = context.createGain(), pan = context.createStereoPanner(), filter = context.createBiquadFilter();
    pan.pan.value = note.pan * .8; filter.type = 'lowpass'; filter.frequency.value = 900 + 3200 * note.vel;
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(.22 * note.vel, t + .008);
    gain.gain.exponentialRampToValueAtTime(.0005, t + note.dur + .5);
    const primary = context.createOscillator(); primary.type = 'triangle'; primary.frequency.value = frequency;
    const overtone = context.createOscillator(); overtone.frequency.value = frequency * 2.76;
    const overtoneGain = context.createGain(); overtoneGain.gain.value = .18;
    primary.connect(filter); overtone.connect(overtoneGain).connect(filter); filter.connect(gain).connect(pan).connect(bus);
    for (const oscillator of [primary, overtone]) { oscillator.start(t); oscillator.stop(t + note.dur + .6); }
  }
  const tickNoise = noiseBuffer(context, .05, 3);
  for (const step of composition.ticks) {
    const source = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain();
    source.buffer = tickNoise; filter.type = 'highpass'; filter.frequency.value = 6000; gain.gain.value = .12;
    source.connect(filter).connect(gain).connect(bus); source.start(step * composition.step);
  }
  const padOutput = context.createGain(); padOutput.connect(bus);
  const padFilter = context.createBiquadFilter(); padFilter.type = 'lowpass'; padFilter.frequency.value = 700; padFilter.connect(padOutput);
  padOutput.gain.setValueAtTime(0, 0);
  for (let s = 0; s < composition.pad.length; s++) {
    const value = composition.pad[s];
    padOutput.gain.linearRampToValueAtTime(.09 * Math.min(1, (value.g + value.w) * 2.2), (s + .5) * composition.step);
  }
  padOutput.gain.linearRampToValueAtTime(0, options.len + .5);
  for (const [midi, detune] of [[composition.rootMidi - 12, -6], [composition.rootMidi - 12, 6], [composition.rootMidi - 5, 0]]) {
    const oscillator = context.createOscillator(); oscillator.type = 'sawtooth'; oscillator.frequency.value = hz(midi); oscillator.detune.value = detune;
    const gain = context.createGain(); gain.gain.value = .33; oscillator.connect(gain).connect(padFilter);
    oscillator.start(0); oscillator.stop(options.len + 1);
  }
  return normalizeBuffer(await context.startRendering());
}

function soundProfile(scene, character, scale, beat = 0) {
  const note = WR.noteForScene(scene, scale, beat);
  const spacious = character === 'spacious', rhythmic = character === 'rhythmic';
  return {
    note, tone: hz(note.midi - 12), overtone: hz(note.midi - 5),
    toneGain: (.025 + scene.density * (rhythmic ? .11 : .085)) * (spacious ? .82 : 1),
    padTone: hz(33 + Math.round((1 - scene.nearestHeight) * 12)),
    padGain: .012 + scene.green * (spacious ? .11 : .075) + scene.water * .085,
    roadGain: scene.road * (rhythmic ? .1 : .065),
    wet: .12 + scene.green * .2 + scene.water * (spacious ? .42 : .3),
    filter: 520 + scene.footprint * 900 + scene.water * 650,
    pan: WR.clamp(scene.pan, -1, 1), rhythm: rhythmic ? .68 : spacious ? 1.45 : 1
  };
}

function loopNoiseBuffer(context) {
  const length = Math.floor(context.sampleRate * .6), buffer = context.createBuffer(1, length, context.sampleRate);
  const values = buffer.getChannelData(0);
  let seed = 41;
  for (let i = 0; i < length; i++) values[i] = ((seed = seed * 16807 % 2147483647) / 2147483647 * 2 - 1) * .7;
  return buffer;
}

class LiveWorldRadio {
  constructor(context, options) {
    this.context = context; this.options = options; this.scene = world.scene;
    this.beat = 0; this.nextBeat = context.currentTime + .04; this.timer = 0; this.active = 0; this.disposed = false;
    this.persistent = [];
    this.compressor = context.createDynamicsCompressor();
    this.compressor.threshold.value = -18; this.compressor.ratio.value = 4; this.compressor.connect(context.destination);
    this.master = context.createGain(); this.master.gain.value = 0; this.master.connect(this.compressor);
    this.bus = context.createGain(); this.dry = context.createGain(); this.dry.gain.value = .9; this.bus.connect(this.dry).connect(this.master);
    this.verb = context.createConvolver(); this.verb.buffer = reverbIR(context, 2.1);
    this.wet = context.createGain(); this.wet.gain.value = .15; this.bus.connect(this.verb).connect(this.wet).connect(this.master);

    this.toneGain = context.createGain(); this.toneGain.gain.value = 0;
    this.toneFilter = context.createBiquadFilter(); this.toneFilter.type = 'lowpass';
    this.tonePan = context.createStereoPanner();
    this.toneGain.connect(this.toneFilter).connect(this.tonePan).connect(this.bus);
    this.toneA = context.createOscillator(); this.toneA.type = 'triangle';
    this.toneB = context.createOscillator(); this.toneB.type = 'sine';
    const overtone = context.createGain(); overtone.gain.value = .2;
    this.toneA.connect(this.toneGain); this.toneB.connect(overtone).connect(this.toneGain);
    this.persistent.push(this.toneA, this.toneB);

    this.padGain = context.createGain(); this.padGain.gain.value = 0;
    this.padFilter = context.createBiquadFilter(); this.padFilter.type = 'lowpass'; this.padFilter.frequency.value = 680;
    this.padGain.connect(this.padFilter).connect(this.bus);
    this.padA = context.createOscillator(); this.padA.type = 'sine';
    this.padB = context.createOscillator(); this.padB.type = 'triangle'; this.padB.detune.value = 5;
    const padBLevel = context.createGain(); padBLevel.gain.value = .28;
    this.padA.connect(this.padGain); this.padB.connect(padBLevel).connect(this.padGain);
    this.persistent.push(this.padA, this.padB);

    this.roadGain = context.createGain(); this.roadGain.gain.value = 0;
    this.roadFilter = context.createBiquadFilter(); this.roadFilter.type = 'highpass'; this.roadFilter.frequency.value = 5200;
    this.roadPan = context.createStereoPanner();
    this.roadNoise = context.createBufferSource(); this.roadNoise.buffer = loopNoiseBuffer(context); this.roadNoise.loop = true;
    this.roadNoise.connect(this.roadFilter).connect(this.roadGain).connect(this.roadPan).connect(this.bus);
    this.persistent.push(this.roadNoise);
    this.tickNoise = noiseBuffer(context, .045, 200);

    const now = context.currentTime;
    for (const source of this.persistent) source.start(now);
    this.setScene(this.scene, true);
    this.timer = setInterval(() => this.schedule(), 35);
  }

  setScene(scene, immediate = false) {
    if (!scene || this.disposed) return;
    this.scene = scene;
    const profile = soundProfile(scene, this.options.character, SCALES[state.scale].steps, this.beat);
    const now = this.context.currentTime, glide = immediate ? .001 : .13;
    this.toneA.frequency.setTargetAtTime(profile.tone, now, glide);
    this.toneB.frequency.setTargetAtTime(profile.overtone, now, glide);
    this.toneGain.gain.setTargetAtTime(profile.toneGain, now, glide);
    this.toneFilter.frequency.setTargetAtTime(profile.filter, now, glide);
    this.tonePan.pan.setTargetAtTime(profile.pan * .72, now, glide);
    this.padA.frequency.setTargetAtTime(profile.padTone, now, glide * 2);
    this.padB.frequency.setTargetAtTime(profile.padTone * 1.498, now, glide * 2);
    this.padGain.gain.setTargetAtTime(profile.padGain, now, glide * 2);
    this.roadGain.gain.setTargetAtTime(profile.roadGain, now, .08);
    this.roadPan.pan.setTargetAtTime(-profile.pan * .3, now, .1);
    this.wet.gain.setTargetAtTime(profile.wet, now, .2);
    this.master.gain.setTargetAtTime(this.options.volume * .72, now, .04);
  }

  schedule() {
    if (this.disposed || this.context.state !== 'running') return;
    const now = this.context.currentTime, horizon = now + .11;
    let safety = 0;
    while (this.nextBeat < horizon && safety++ < 4) {
      const scene = this.scene || world.scene;
      if (scene) {
        const profile = soundProfile(scene, this.options.character, SCALES[state.scale].steps, this.beat);
        if (scene.density > .08 && scene.seed + (this.beat % 4) * .13 < scene.density * 1.35 + .28) this.pluck(profile, this.nextBeat);
        if (scene.road > .16) this.tick(scene, this.nextBeat);
      }
      const profile = scene ? soundProfile(scene, this.options.character, SCALES[state.scale].steps, this.beat) : { rhythm: 1 };
      this.nextBeat += 60 / this.options.pace * profile.rhythm / 2;
      this.beat++;
    }
    if (this.nextBeat < now) this.nextBeat = now + .05;
  }

  pluck(profile, time) {
    if (this.active >= 6) return;
    const context = this.context, oscillator = context.createOscillator(), gain = context.createGain(), pan = context.createStereoPanner();
    const duration = this.options.character === 'spacious' ? .9 : .52;
    oscillator.type = this.options.character === 'rhythmic' ? 'square' : 'triangle'; oscillator.frequency.value = hz(profile.note.midi);
    gain.gain.setValueAtTime(0, time); gain.gain.linearRampToValueAtTime(.11 * profile.note.velocity, time + .008);
    gain.gain.exponentialRampToValueAtTime(.0005, time + duration);
    pan.pan.value = profile.pan * .82;
    oscillator.connect(gain).connect(pan).connect(this.bus);
    this.active++;
    oscillator.onended = () => {
      oscillator.disconnect(); gain.disconnect(); pan.disconnect();
      this.active = Math.max(0, this.active - 1);
    };
    oscillator.start(time); oscillator.stop(time + duration + .03);
  }

  tick(scene, time) {
    if (this.active >= 6) return;
    const context = this.context, source = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain(), pan = context.createStereoPanner();
    source.buffer = this.tickNoise;
    filter.type = 'highpass'; filter.frequency.value = 5000; gain.gain.value = .08 * scene.road; pan.pan.value = -scene.pan * .28;
    source.connect(filter).connect(gain).connect(pan).connect(this.bus);
    this.active++;
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); pan.disconnect(); this.active = Math.max(0, this.active - 1); };
    source.start(time);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    clearInterval(this.timer);
    const now = this.context.currentTime;
    this.master.gain.cancelScheduledValues(now); this.master.gain.setTargetAtTime(0, now, .025);
    for (const source of this.persistent) {
      try { source.stop(now + .09); } catch {}
    }
    setTimeout(() => {
      for (const node of [this.bus, this.dry, this.verb, this.wet, this.master, this.compressor, this.toneGain, this.toneFilter, this.tonePan,
        this.padGain, this.padFilter, this.roadGain, this.roadFilter, this.roadPan]) {
        try { node.disconnect(); } catch {}
      }
    }, 120);
  }
}

async function renderWorldRadio(snapshot) {
  const seconds = snapshot.len, rate = 44100;
  const context = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  const options = { ...snapshot, route: snapshot.route.slice() };
  const sampler = world.sampler, compressor = context.createDynamicsCompressor();
  compressor.threshold.value = -16; compressor.ratio.value = 4; compressor.connect(context.destination);
  const master = context.createGain(); master.gain.setValueAtTime(0, 0); master.gain.linearRampToValueAtTime(options.volume * .72, .2);
  master.gain.setValueAtTime(options.volume * .72, Math.max(.2, seconds - .25)); master.gain.linearRampToValueAtTime(0, seconds);
  master.connect(compressor);
  const bus = context.createGain(), dry = context.createGain(); dry.gain.value = .9; bus.connect(dry).connect(master);
  const verb = context.createConvolver(); verb.buffer = reverbIR(context, 2.1);
  const wet = context.createGain(); bus.connect(verb).connect(wet).connect(master);

  const tone = context.createOscillator(), toneOver = context.createOscillator();
  const toneGain = context.createGain(), toneFilter = context.createBiquadFilter(), tonePan = context.createStereoPanner();
  tone.type = 'triangle'; toneOver.type = 'sine'; toneFilter.type = 'lowpass';
  const overGain = context.createGain(); overGain.gain.value = .18;
  tone.connect(toneGain); toneOver.connect(overGain).connect(toneGain); toneGain.connect(toneFilter).connect(tonePan).connect(bus);
  tone.start(0); toneOver.start(0); tone.stop(seconds); toneOver.stop(seconds);

  const pad = context.createOscillator(), padOver = context.createOscillator();
  const padGain = context.createGain(), padFilter = context.createBiquadFilter();
  pad.type = 'sine'; padOver.type = 'triangle'; padOver.detune.value = 5; padFilter.type = 'lowpass'; padFilter.frequency.value = 680;
  const padOverGain = context.createGain(); padOverGain.gain.value = .26;
  pad.connect(padGain); padOver.connect(padOverGain).connect(padGain); padGain.connect(padFilter).connect(bus);
  pad.start(0); padOver.start(0); pad.stop(seconds); padOver.stop(seconds);

  const road = context.createBufferSource(), roadFilter = context.createBiquadFilter(), roadGain = context.createGain();
  road.buffer = loopNoiseBuffer(context); road.loop = true; roadFilter.type = 'highpass'; roadFilter.frequency.value = 5200;
  road.connect(roadFilter).connect(roadGain).connect(bus); road.start(0); road.stop(seconds);

  const first = sampler.sample(0, 0), firstProfile = soundProfile(first, options.character, SCALES[options.scale].steps);
  tone.frequency.value = firstProfile.tone; toneOver.frequency.value = firstProfile.overtone; toneGain.gain.value = firstProfile.toneGain;
  pad.frequency.value = firstProfile.padTone; padOver.frequency.value = firstProfile.padTone * 1.498; padGain.gain.value = firstProfile.padGain;
  roadGain.gain.value = firstProfile.roadGain; wet.gain.value = firstProfile.wet; toneFilter.frequency.value = firstProfile.filter; tonePan.pan.value = 0;
  const sceneSteps = Math.ceil(seconds * 8);
  const routeScene = progress => {
    const point = WR.sampleRoute(options.route, progress);
    return sampler.sample(point.x, point.y);
  };
  for (let i = 0; i <= sceneSteps; i++) {
    const time = i / sceneSteps * seconds, profile = soundProfile(routeScene(i / sceneSteps), options.character, SCALES[options.scale].steps, Math.floor(time * 2));
    tone.frequency.linearRampToValueAtTime(profile.tone, time); toneOver.frequency.linearRampToValueAtTime(profile.overtone, time);
    toneGain.gain.linearRampToValueAtTime(profile.toneGain, time); toneFilter.frequency.linearRampToValueAtTime(profile.filter, time); tonePan.pan.linearRampToValueAtTime(profile.pan * .72, time);
    pad.frequency.linearRampToValueAtTime(profile.padTone, time); padOver.frequency.linearRampToValueAtTime(profile.padTone * 1.498, time);
    padGain.gain.linearRampToValueAtTime(profile.padGain, time); roadGain.gain.linearRampToValueAtTime(profile.roadGain, time);
    wet.gain.linearRampToValueAtTime(profile.wet, time);
  }
  let beat = 0, time = 0;
  while (time < seconds - .001) {
    const scene = routeScene(time / seconds), profile = soundProfile(scene, options.character, SCALES[options.scale].steps, beat);
    if (scene.density > .08 && scene.seed + (beat % 4) * .13 < scene.density * 1.35 + .28) {
      const oscillator = context.createOscillator(), gain = context.createGain(), pan = context.createStereoPanner(), duration = options.character === 'spacious' ? .9 : .52;
      oscillator.type = options.character === 'rhythmic' ? 'square' : 'triangle'; oscillator.frequency.value = hz(profile.note.midi); pan.pan.value = profile.pan * .82;
      gain.gain.setValueAtTime(0, time); gain.gain.linearRampToValueAtTime(.11 * profile.note.velocity, time + .008);
      gain.gain.exponentialRampToValueAtTime(.0005, Math.min(seconds, time + duration));
      oscillator.connect(gain).connect(pan).connect(bus); oscillator.start(time); oscillator.stop(Math.min(seconds, time + duration + .03));
    }
    if (scene.road > .16) {
      const source = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain(), pan = context.createStereoPanner();
      source.buffer = noiseBuffer(context, .045, 200 + beat * 13); filter.type = 'highpass'; filter.frequency.value = 5000; gain.gain.value = .08 * scene.road;
      pan.pan.value = -scene.pan * .28; source.connect(filter).connect(gain).connect(pan).connect(bus); source.start(time);
    }
    time += 60 / options.pace * profile.rhythm / 2; beat++;
  }
  return normalizeBuffer(await context.startRendering());
}

const canvas = $('c'), picture = canvas.getContext('2d'), SIZE = 900;
let audioContext = null, scoreSource = null, radioEngine = null, startedAt = 0, animationFrame = 0;
let scoreCurrent = null, scoreBuild = 0, compositionBusy = false, mapBusy = false, exporting = false, starting = false;
let retryWith = null, lastDrawAt = -Infinity, pointerId = null, loadId = 0, sceneAnnouncement = 0;

function draw(time = -1) {
  const data = state.data, styles = getComputedStyle(document.body);
  const foreground = styles.getPropertyValue('--fg').trim(), field = styles.getPropertyValue('--field').trim(), accent = styles.getPropertyValue('--acc').trim();
  picture.setTransform(canvas.width / SIZE, 0, 0, canvas.height / SIZE, 0, 0);
  picture.fillStyle = field; picture.fillRect(0, 0, SIZE, SIZE);
  if (!data) return;
  const R = data.R, project = ([x, y]) => [(x + R) / (2 * R) * SIZE, (R - y) / (2 * R) * SIZE];
  const fill = (rings, colour) => {
    picture.beginPath();
    for (const ring of rings) ring.forEach((point, index) => { const p = project(point); index ? picture.lineTo(...p) : picture.moveTo(...p); });
    picture.fillStyle = colour; picture.fill('evenodd');
  };
  for (const polygon of data.green) fill(polygon, 'rgb(90 150 90 / .22)');
  for (const polygon of data.water) fill(polygon, 'rgb(70 120 190 / .25)');
  picture.strokeStyle = 'rgb(128 128 128 / .45)'; picture.lineCap = 'round';
  for (const road of data.roads) {
    picture.lineWidth = ['primary', 'secondary', 'trunk', 'motorway'].includes(road.cls) ? 5 : 2.5;
    picture.beginPath(); picture.moveTo(...project(road.a)); picture.lineTo(...project(road.b)); picture.stroke();
  }
  const maxHeight = Math.max(12, ...data.buildings.map(building => building.h));
  for (const building of data.buildings) {
    const height = Math.log(Math.max(3, building.h) / 3) / Math.log(maxHeight / 3);
    fill(building.rings, `color-mix(in srgb, ${foreground} ${Math.round(25 + 60 * height)}%, ${field})`);
  }

  if (state.mode === 'radio') {
    picture.save();
    if (world.route.length > 1) {
      picture.strokeStyle = accent; picture.globalAlpha = .55; picture.lineWidth = 4; picture.setLineDash([12, 10]);
      picture.beginPath(); world.route.forEach((point, index) => {
        const p = project([point.x, point.y]); index ? picture.lineTo(...p) : picture.moveTo(...p);
      });
      picture.stroke(); picture.setLineDash([]); picture.globalAlpha = 1;
    }
    const [x, y] = project([world.listener.x, world.listener.y]);
    picture.fillStyle = field; picture.strokeStyle = accent; picture.lineWidth = 8;
    picture.beginPath(); picture.arc(x, y, 17, 0, Math.PI * 2); picture.fill(); picture.stroke();
    picture.fillStyle = accent; picture.beginPath(); picture.arc(x, y, 5, 0, Math.PI * 2); picture.fill();
    picture.restore();
    return;
  }
  if (!scoreCurrent || time < 0) return;
  for (const note of scoreCurrent.composition.notes) {
    const age = time - note.t;
    if (age >= 0 && age < note.dur + .4) {
      picture.globalAlpha = Math.max(0, 1 - age / (note.dur + .4)); fill(note.b.rings, accent); picture.globalAlpha = 1;
    }
  }
  const progress = Math.min(1, time / state.len); picture.strokeStyle = accent; picture.lineWidth = 3; picture.beginPath();
  if (state.sweep === 'we') { picture.moveTo(progress * SIZE, 0); picture.lineTo(progress * SIZE, SIZE); }
  else if (state.sweep === 'sn') { picture.moveTo(0, SIZE - progress * SIZE); picture.lineTo(SIZE, SIZE - progress * SIZE); }
  else picture.arc(SIZE / 2, SIZE / 2, progress * SIZE / 2 * Math.SQRT2, 0, Math.PI * 2);
  picture.stroke();
}

function isPlaying() { return Boolean(scoreSource || radioEngine); }

function showStatus(message, kind, retry = null) {
  $('status').textContent = message;
  if (kind) $('msg').dataset.state = kind; else delete $('msg').dataset.state;
  if (!retry && document.activeElement === $('retry')) canvas.focus();
  retryWith = retry; $('retry').hidden = !retry;
}

function transportReady() { return Boolean(state.data && !mapBusy && !compositionBusy && !starting && !exporting); }

function syncInterface() {
  $('modes').querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode)));
  $('sweep').querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.v === state.sweep)));
  $('scale').value = state.scale; $('length').value = String(state.len); $('radius').value = String(state.R);
  $('character').value = state.character; $('pace').value = String(state.pace);
  $('volume').value = String(Math.round(state.volume * 100)); $('volumeValue').textContent = `${Math.round(state.volume * 100)}%`;
  $('radioControls').hidden = state.mode !== 'radio'; $('sweepControls').hidden = state.mode === 'radio'; $('mapbadge').hidden = state.mode !== 'radio';
  canvas.classList.toggle('is-radio', state.mode === 'radio');
  canvas.tabIndex = state.mode === 'radio' ? 0 : -1;
  canvas.setAttribute('role', state.mode === 'radio' ? 'application' : 'img');
  canvas.setAttribute('aria-keyshortcuts', state.mode === 'radio' ? 'ArrowUp ArrowDown ArrowLeft ArrowRight Home' : '');
  const ready = transportReady();
  $('play').disabled = !state.data || starting || !isPlaying() && (!ready || state.mode === 'score' && !scoreCurrent);
  $('wav').disabled = !ready || state.mode === 'score' && !scoreCurrent;
  $('play').setAttribute('aria-pressed', String(isPlaying()));
  $('play').textContent = isPlaying() ? 'Stop' : state.mode === 'radio' ? 'Start radio' : 'Play';
  $('wav').textContent = exporting ? 'Rendering…' : 'Save WAV';
  $('search').setAttribute('aria-busy', String(mapBusy));
  $('q').disabled = mapBusy; $('search').querySelector('button[type=submit]').disabled = mapBusy;
  $('presets').querySelectorAll('button').forEach(button => button.disabled = mapBusy);
  $('radius').disabled = mapBusy;
  if (state.mode === 'radio') {
    const description = world.scene ? WR.describeScene(world.scene) : 'listener ready';
    $('mapbadge').textContent = `World Radio · ${description}`;
    $('cmeta').textContent = `${world.route.length} route points · ${state.len} s · ${SCALES[state.scale].label}`;
  } else if (scoreCurrent) {
    scoreMetadata();
    $('cmeta').textContent = `${scoreCurrent.composition.notes.length} notes · ${scoreCurrent.composition.ticks.length} road ticks · ${state.len} s · ${SCALES[state.scale].label}`;
  } else if (state.data) {
    scoreMetadata();
  }
}

function persist() {
  history.replaceState(null, '', '#' + new URLSearchParams({
    lat: state.lat.toFixed(5), lon: state.lon.toFixed(5), r: state.R, n: state.name,
    s: state.sweep, k: state.scale, l: state.len, m: state.mode, c: state.character,
    p: state.pace, v: Math.round(state.volume * 100)
  }));
}

function scoreMetadata() {
  const mapLabel = `${state.name}, ${state.R * 2} metres across, ${state.data.buildings.length} building pieces`;
  canvas.setAttribute('aria-label', `Top-down map of ${mapLabel}.`);
}

function resetWorld() {
  world.sampler = state.data ? WR.createSceneSampler(state.data) : null;
  world.listener = { x: 0, y: 0 };
  world.route = [{ x: 0, y: 0 }];
  world.scene = world.sampler?.sample(0, 0) || null;
  if (radioEngine) radioEngine.dispose();
  radioEngine = null;
  $('radioScene').textContent = world.scene ? `${WR.describeScene(world.scene)}. Move with a drag or arrow key.` : 'Move through the map to compose a scene.';
  syncInterface();
}

function updateWorldScene({ announce = true } = {}) {
  if (!world.sampler) return;
  world.scene = world.sampler.sample(world.listener.x, world.listener.y);
  radioEngine?.setScene(world.scene);
  const coordinates = `${world.listener.x >= 0 ? 'east' : 'west'} ${Math.round(Math.abs(world.listener.x))} m, ${world.listener.y >= 0 ? 'north' : 'south'} ${Math.round(Math.abs(world.listener.y))} m`;
  const text = `${WR.describeScene(world.scene)}. ${coordinates}.`;
  $('mapbadge').textContent = `World Radio · ${WR.describeScene(world.scene)}`;
  canvas.setAttribute('aria-label', `Interactive World Radio map of ${state.name}. Listener ${coordinates}. ${text}`);
  clearTimeout(sceneAnnouncement);
  if (announce) sceneAnnouncement = setTimeout(() => { $('radioScene').textContent = text; }, 180);
  else $('radioScene').textContent = text;
  draw();
  syncInterface();
}

async function rebuild() {
  stopTransport();
  scoreCurrent = null;
  compositionBusy = state.mode === 'score' && Boolean(state.data);
  if (!state.data) { syncInterface(); return; }
  if (state.mode === 'radio') {
    updateWorldScene({ announce: false }); syncInterface(); return;
  }
  const build = ++scoreBuild;
  showStatus('Composing…', 'loading'); syncInterface();
  try {
    const composition = score(state.data, state);
    const buffer = await renderScore(composition, state);
    if (build !== scoreBuild || state.mode !== 'score') return;
    scoreCurrent = { composition, buffer };
    showStatus(`${composition.notes.length} buildings ring, ${state.data.buildings.length} pieces mapped.`);
    draw();
  } catch (error) {
    if (build === scoreBuild) showStatus(`Couldn’t compose this block. ${why(error, 'audio renderer')}`, 'error', () => rebuild());
  } finally {
    if (build === scoreBuild) { compositionBusy = false; syncInterface(); }
  }
}

function animateScore() {
  if (!scoreSource || !audioContext) return;
  const time = audioContext.currentTime - startedAt;
  const reduced = motionQuery.matches;
  const now = performance.now();
  if (!reduced || now - lastDrawAt > 180) { draw((time % state.len)); lastDrawAt = now; }
  animationFrame = requestAnimationFrame(animateScore);
}

async function readyAudioContext() {
  const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AudioContextClass) throw new Error('Web Audio is unavailable');
  if (!audioContext || audioContext.state === 'closed') {
    audioContext = new AudioContextClass({ latencyHint: 'interactive' });
    audioContext.addEventListener('statechange', () => {
      if (isPlaying() && ['suspended', 'interrupted', 'closed'].includes(audioContext.state)) stopTransport(false);
    });
  }
  if (audioContext.state !== 'running') await audioContext.resume();
  if (audioContext.state !== 'running') throw new Error('Audio context is suspended');
  return audioContext;
}

async function playTransport() {
  if (isPlaying()) return stopTransport(true, 'Playback stopped.');
  if (!state.data) return;
  if (document.hidden) return showStatus('Return to this tab, then start playback.', 'warn');
  starting = true; syncInterface();
  try {
    const context = await readyAudioContext();
    if (state.mode === 'radio') {
      radioEngine = new LiveWorldRadio(context, state);
      radioEngine.setScene(world.scene);
      showStatus('World Radio is live. Move the listener to change the scene.');
    } else {
      if (!scoreCurrent) return;
      scoreSource = context.createBufferSource(); scoreSource.buffer = scoreCurrent.buffer; scoreSource.loop = true; scoreSource.loopEnd = state.len;
      scoreSource.connect(context.destination); scoreSource.start(); startedAt = context.currentTime;
      animationFrame = requestAnimationFrame(animateScore);
      showStatus('Score is playing.');
    }
  } catch (error) {
    stopTransport();
    showStatus(`Audio couldn’t start. ${error.message.includes('unavailable') ? 'This browser does not support Web Audio.' : 'Check this tab’s audio permissions, then press Play again.'}`, 'error');
  } finally {
    starting = false; syncInterface();
  }
}

function stopTransport(announce = false, message = '') {
  if (scoreSource) {
    try { scoreSource.stop(); } catch {}
    try { scoreSource.disconnect(); } catch {}
    scoreSource = null;
  }
  radioEngine?.dispose(); radioEngine = null;
  cancelAnimationFrame(animationFrame); animationFrame = 0;
  draw();
  syncInterface();
  if (announce && message) showStatus(message);
}

function download(blob, filename) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob); link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}

async function exportWav() {
  if (exporting || !state.data) return;
  exporting = true; syncInterface(); showStatus('Rendering WAV…', 'loading');
  try {
    const snapshot = {
      mode: state.mode, name: state.name, len: state.len, character: state.character,
      pace: state.pace, volume: state.volume, scale: state.scale, route: world.route.slice()
    };
    const buffer = snapshot.mode === 'radio' ? await renderWorldRadio(snapshot) : scoreCurrent?.buffer;
    if (!buffer) throw new Error('Composition is unavailable');
    download(WR.wavBlob(buffer, snapshot.mode === 'radio' ? snapshot.len : snapshot.len + 3),
      `city-score-${snapshot.mode === 'radio' ? 'world-radio-' : ''}${snapshot.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'somewhere'}.wav`);
    showStatus(`Saved ${snapshot.mode === 'radio' ? 'World Radio' : 'score'} WAV (${snapshot.len} s${snapshot.mode === 'score' ? ' plus reverb tail' : ''}, 16-bit stereo).`);
  } catch (error) {
    showStatus(`Couldn’t export the WAV. ${why(error, 'audio renderer')}`, 'error', () => exportWav());
  } finally {
    exporting = false; syncInterface();
  }
}

function moveListener(x, y, record = true) {
  if (!world.sampler) return;
  world.listener.x = WR.clamp(x, -state.data.R, state.data.R);
  world.listener.y = WR.clamp(y, -state.data.R, state.data.R);
  if (record) world.route = WR.appendRoute(world.route, world.listener.x, world.listener.y, Math.max(5, state.data.R / 35), 180);
  updateWorldScene();
}

function pointerPoint(event) {
  const bounds = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - bounds.left) / bounds.width * 2 - 1) * state.data.R,
    y: (1 - (event.clientY - bounds.top) / bounds.height * 2) * state.data.R
  };
}

function switchMode(mode) {
  if (!['score', 'radio'].includes(mode) || state.mode === mode) return;
  stopTransport();
  state.mode = mode;
  ++scoreBuild; compositionBusy = false; scoreCurrent = null;
  persist(); showStatus(mode === 'radio' ? 'World Radio is ready. Press Start radio to hear it; moving the listener is silent until then.' : 'Score mode selected.');
  syncInterface(); draw();
  if (mode === 'score' && state.data) rebuild();
  else updateWorldScene({ announce: false });
}

async function fetchJson(url, timeout = 10000) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (error) {
    if (controller.signal.aborted) throw new DOMException('Request timed out', 'TimeoutError');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function go(latitude, longitude, name, radius = state.R) {
  const request = ++loadId;
  stopTransport(); mapBusy = true; syncInterface();
  showStatus(`Loading ${name}…`, 'loading'); $('cname').textContent = name;
  try {
    const data = await loadArea(latitude, longitude, radius);
    if (request !== loadId) return;
    Object.assign(state, { lat: latitude, lon: longitude, name, R: radius, data });
    $('cname').textContent = name; scoreMetadata(); resetWorld(); persist();
    mapBusy = false; syncInterface();
    await rebuild();
  } catch (error) {
    if (request !== loadId) return;
    mapBusy = false; $('cname').textContent = state.name;
    const previous = state.data ? ' The previous block remains available.' : '';
    showStatus(`Couldn’t load ${name}. ${why(error, 'map server')}${previous}`, state.data ? 'warn' : 'error', () => go(latitude, longitude, name, radius));
    syncInterface(); draw();
  } finally {
    if (request === loadId) { mapBusy = false; syncInterface(); }
  }
}

async function searchPlace(query) {
  if (mapBusy) return;
  mapBusy = true; syncInterface(); showStatus(`Searching for “${query}”…`, 'loading');
  try {
    const [hit] = await fetchJson(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`);
    mapBusy = false;
    if (!hit) {
      showStatus(`Nothing found for “${query}”. Try a street with its city.`, 'warn'); syncInterface(); return;
    }
    await go(+hit.lat, +hit.lon, hit.name || hit.display_name.split(',')[0]);
  } catch (error) {
    mapBusy = false;
    showStatus(`Couldn’t search for “${query}”. ${why(error, 'place search')}`, 'error', () => searchPlace(query));
    syncInterface();
  }
}

const why = (error, resource) => error?.name === 'TimeoutError' ? `The ${resource} took too long to answer.`
  : error instanceof TypeError ? `The ${resource} can’t be reached; check your connection.`
  : `The ${resource} had a problem; try again in a moment.`;

for (const [name, latitude, longitude] of [
  ['Warsaw Old Town', 52.2497, 21.0122], ['Flatiron, NYC', 40.7411, -73.9897],
  ['Eixample, Barcelona', 41.3936, 2.1630], ['Rialto, Venice', 45.4380, 12.3359],
  ['Shibuya, Tokyo', 35.6595, 139.7005], ['Central Park South', 40.7681, -73.9772]
]) {
  const button = document.createElement('button'); button.type = 'button'; button.textContent = name;
  button.addEventListener('click', () => go(latitude, longitude, name)); $('presets').append(button);
}
for (const [key, value] of Object.entries(SCALES)) $('scale').add(new Option(value.label, key));
for (const [key, value] of Object.entries(SWEEPS)) {
  const button = document.createElement('button'); button.type = 'button'; button.textContent = value; button.title = SWEEP_TITLES[key]; button.dataset.v = key;
  button.addEventListener('click', () => { state.sweep = key; ++scoreBuild; persist(); rebuild(); }); $('sweep').append(button);
}

$('modes').addEventListener('click', event => { const button = event.target.closest('button[data-mode]'); if (button) switchMode(button.dataset.mode); });
$('play').addEventListener('click', playTransport);
$('wav').addEventListener('click', exportWav);
$('retry').addEventListener('click', () => retryWith?.());
$('search').addEventListener('submit', event => { event.preventDefault(); const query = $('q').value.trim(); if (query) searchPlace(query); });
$('radius').addEventListener('change', event => go(state.lat, state.lon, state.name, +event.target.value));
$('scale').addEventListener('change', event => {
  state.scale = event.target.value; persist();
  if (state.mode === 'radio') { radioEngine?.setScene(world.scene); updateWorldScene({ announce: false }); }
  else rebuild();
});
$('length').addEventListener('change', event => {
  state.len = +event.target.value; persist();
  if (state.mode === 'radio') syncInterface();
  else rebuild();
});
$('character').addEventListener('change', event => { state.character = event.target.value; persist(); radioEngine?.setScene(world.scene); });
$('pace').addEventListener('change', event => { state.pace = +event.target.value; persist(); radioEngine?.setScene(world.scene); });
$('volume').addEventListener('input', event => { state.volume = +event.target.value / 100; $('volumeValue').textContent = `${event.target.value}%`; radioEngine?.setScene(world.scene); persist(); });
$('clearRoute').addEventListener('click', () => { world.route = [{ ...world.listener }]; showStatus('World Radio route reset.'); draw(); syncInterface(); });
$('centre').addEventListener('click', () => moveListener(0, 0));
document.querySelectorAll('[data-move]').forEach(button => button.addEventListener('click', () => {
  const step = state.R * .09, x = world.listener.x, y = world.listener.y;
  moveListener(x + (button.dataset.move === 'east' ? step : button.dataset.move === 'west' ? -step : 0),
    y + (button.dataset.move === 'north' ? step : button.dataset.move === 'south' ? -step : 0));
}));

canvas.addEventListener('pointerdown', event => {
  if (state.mode !== 'radio' || !state.data || event.button !== 0) return;
  pointerId = event.pointerId; canvas.setPointerCapture(pointerId); canvas.focus();
  const point = pointerPoint(event); moveListener(point.x, point.y);
});
canvas.addEventListener('pointermove', event => {
  if (event.pointerId !== pointerId || state.mode !== 'radio') return;
  const point = pointerPoint(event); moveListener(point.x, point.y);
});
canvas.addEventListener('pointerup', event => {
  if (event.pointerId !== pointerId) return;
  if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
  pointerId = null;
});
canvas.addEventListener('pointercancel', () => { pointerId = null; });
canvas.addEventListener('keydown', event => {
  if (state.mode !== 'radio' || !state.data) return;
  const directions = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  if (event.key === 'Home') { event.preventDefault(); moveListener(0, 0); return; }
  if (!directions[event.key]) return;
  event.preventDefault();
  const [x, y] = directions[event.key], step = state.R * (event.shiftKey ? .16 : .055);
  moveListener(world.listener.x + x * step, world.listener.y + y * step);
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  if (isPlaying()) {
    stopTransport(); showStatus('Playback paused because this tab was hidden. Press Play or Start radio to continue.', 'warn');
  }
  audioContext?.suspend().catch(() => {});
});
motionQuery.addEventListener?.('change', () => draw(isPlaying() && scoreSource ? (audioContext.currentTime - startedAt) % state.len : -1));
window.addEventListener('pagehide', () => { stopTransport(); audioContext?.close().catch(() => {}); });

const dpr = Math.min(2, devicePixelRatio || 1);
canvas.width = canvas.height = Math.round(SIZE * dpr);
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get('lat') && Number.isFinite(+hash.get('lat')) && Number.isFinite(+hash.get('lon'))) {
  state.R = [120, 200, 320].includes(+hash.get('r')) ? +hash.get('r') : 200;
  if (SWEEPS[hash.get('s')]) state.sweep = hash.get('s');
  if (SCALES[hash.get('k')]) state.scale = hash.get('k');
  if ([12, 20, 32].includes(+hash.get('l'))) state.len = +hash.get('l');
  if (['score', 'radio'].includes(hash.get('m'))) state.mode = hash.get('m');
  if (['balanced', 'spacious', 'rhythmic'].includes(hash.get('c'))) state.character = hash.get('c');
  if ([42, 72, 104].includes(+hash.get('p'))) state.pace = +hash.get('p');
  if (hash.has('v') && Number.isFinite(+hash.get('v'))) state.volume = WR.clamp(+hash.get('v') / 100, .15, 1);
  syncInterface(); go(+hash.get('lat'), +hash.get('lon'), hash.get('n') || 'Somewhere', state.R);
} else {
  syncInterface(); go(state.lat, state.lon, state.name);
}

import { PRESETS, preset, describe, cardSVG, sheetSVG, synthesize, blankCard, trackTop, COLS, RATE, SECONDS, RANGE_DB, LOW, HIGH,
  TRACKS, TRACK_COLS, TRACK_X, TRACK_H, COL, CARD_W, CARD_H } from './card.mjs';
import { soundToCard, toMono16k, candidates, loudness, NoTune, SR } from './pitch.mjs';
import { agree } from './reader.mjs';

const $ = id => document.getElementById(id);
const pressed = (id, on) => $(id).setAttribute('aria-pressed', String(on));
const say = (id, text, state) => { $(id).textContent = text; if (state) $(id).dataset.state = state; else delete $(id).dataset.state; };

let card = preset('ode'), picked = 'ode', view = 'card';
let ctx = null, voice = null, humming = null, camera = null;

/* ---------- The card ---------- */
function draw() {
  $('art').innerHTML = cardSVG(card);
  $('paper').innerHTML = $('paper').classList.contains('sheet') ? sheetSVG(card) : cardSVG(card);
}

function setCard(next, id = '') {
  stop();
  card = next; picked = id;
  $('title').value = card.title;
  $('tune').textContent = describe(card);
  for (const b of $('presets').children) b.setAttribute('aria-pressed', String(b.dataset.id === picked));
  draw();
}

function show(next) {
  view = next;
  if (view !== 'read') stopCamera();
  if (view !== 'card') { stop(); humming?.cancel(); }
  $('card-view').hidden = view !== 'card';
  $('read-view').hidden = view !== 'read';
  pressed('view-card', view === 'card'); pressed('view-read', view === 'read');
}

/* ---------- Playing ---------- */
// Called inside a click, so Safari lets the sound start later, when the camera finds the card
function wake() {
  ctx ??= new AudioContext();
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  return ctx;
}

function stop() {
  if (!voice) return;
  voice.onended = null;
  voice.stop();
  voice = null;
  $('needle').hidden = true;
  pressed('play', false); $('play').textContent = 'Play card';
}

function placeNeedle(col) {
  const t = Math.min(TRACKS - 1, Math.floor(col / TRACK_COLS)), s = $('needle').style;
  s.left = (TRACK_X + (col - t * TRACK_COLS) * COL) / CARD_W * 100 + '%';
  s.top = (trackTop(t) - .8) / CARD_H * 100 + '%';
  s.height = (TRACK_H + 1.6) / CARD_H * 100 + '%';
  $('needle').hidden = false;
}

function play() {
  stop();
  const audio = wake(), pcm = synthesize(card, audio.sampleRate), buffer = audio.createBuffer(1, pcm.length, audio.sampleRate);
  buffer.copyToChannel(pcm, 0);
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.connect(audio.destination);
  source.onended = stop;
  const start = audio.currentTime + .05;
  source.start(start);
  voice = source;
  pressed('play', true); $('play').textContent = 'Stop';
  const step = () => {
    if (voice !== source) return;
    placeNeedle(Math.max(0, Math.min(COLS - 1, (audio.currentTime - start) * RATE)));
    requestAnimationFrame(step);
  };
  step();
}

/* ---------- Sound in ---------- */
const NO_TUNE = 'No clear tune in there. Hum or whistle one steady voice, a little closer to the microphone.';

function useSound(x, title, source) {
  try {
    const { card: next, moved } = soundToCard(x, title, source);
    setCard(next);
    const by = Math.abs(moved) % 12 ? `${Math.abs(moved)} semitones` : Math.abs(moved) === 12 ? 'an octave' : 'two octaves';
    const shift = moved ? ` It sat outside the card’s two octaves, so the whole tune moved ${moved < 0 ? 'down' : 'up'} ${by.replace(/^1 semitones/, 'a semitone')}.` : '';
    say('status', `Cut into the card.${shift} Press Play to hear what the paper holds.`);
    return true;
  } catch (error) {
    if (!(error instanceof NoTune)) throw error;
    say('status', NO_TUNE, 'warn');
    return false;
  }
}

$('sound-file').onchange = async ({ target }) => {
  const file = target.files[0];
  target.value = '';
  if (!file) return;
  humming?.cancel();
  show('card'); stop();
  say('status', 'Listening to the file…');
  try {
    const audio = await wake().decodeAudioData(await file.arrayBuffer());
    const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
    useSound(toMono16k(channels, audio.sampleRate), file.name.replace(/\.[^.]+$/, '').slice(0, 40), 'From a sound file');
  } catch { say('status', 'This browser can’t open that file. Try WAV, MP3 or M4A.', 'error'); }
};

// Hands the microphone's samples to the page, 2048 at a time
const RECORDER = `registerProcessor('recorder', class extends AudioWorkletProcessor {
  buf = new Float32Array(2048); n = 0;
  process([input]) {
    for (const v of input[0] ?? []) {
      this.buf[this.n++] = v;
      if (this.n === this.buf.length) { this.port.postMessage(this.buf); this.n = 0; }
    }
    return true;
  }
});`;
let recorderReady = null;
function loadRecorder(audio) {
  const url = URL.createObjectURL(new Blob([RECORDER], { type: 'text/javascript' }));
  recorderReady ??= audio.audioWorklet.addModule(url).catch(error => { recorderReady = null; throw error; });
  return recorderReady.finally(() => URL.revokeObjectURL(url));
}

// Hum: the line is cut live while the sound comes in, then once more with the whole tune in view
async function hum() {
  if (humming) return humming.finish();
  show('card'); stop();
  const before = card, idBefore = picked, chunks = [], live = blankCard('', '');
  let stream, node, timer, tail = new Float32Array(0), heard = 0, started = -1, col = 0, floor = 0, peak = 0, tick = 0;
  const audio = wake();
  const close = () => {
    clearTimeout(timer);
    node?.disconnect(); stream?.getTracks().forEach(t => t.stop());
    humming = null;
    pressed('hum', false); $('hum').textContent = 'Hum a tune'; $('play').disabled = false;
  };
  const session = humming = {
    cancel() { if (humming !== session) return; close(); setCard(before, idBefore); say('status', ''); },
    finish() {
      if (humming !== session) return;
      close();
      const all = new Float32Array(chunks.length * 2048);
      chunks.forEach((c, i) => all.set(c, i * 2048));
      // From just before the first sound, so a click on the button isn't part of the tune
      const from = started < 0 ? all.length : Math.max(0, started - Math.round(audio.sampleRate * .15));
      if (!useSound(toMono16k([all.subarray(from)], audio.sampleRate), 'My tune', 'Hummed')) setCard(before, idBefore), say('status', NO_TUNE, 'warn');
    },
  };
  pressed('hum', true); $('hum').textContent = 'Stop'; $('play').disabled = true;
  say('status', 'Waiting for the microphone…');
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotSupportedError');
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    await loadRecorder(audio);
    if (humming !== session) { stream.getTracks().forEach(t => t.stop()); return; }
    node = new AudioWorkletNode(audio, 'recorder', { numberOfOutputs: 0 });
    audio.createMediaStreamSource(stream).connect(node);
  } catch (error) {
    if (humming !== session) return;
    close();
    say('status', error.name === 'NotAllowedError' ? 'Microphone access was denied. Open a sound file instead, or pick a built-in tune.'
      : error.name === 'NotFoundError' ? 'No microphone found. Open a sound file instead.' : 'This browser can’t record here. Open a sound file instead.', 'warn');
    return;
  }
  say('status', 'Listening. Start humming when you’re ready.');
  timer = setTimeout(() => session.finish(), 12000); // nobody hummed
  node.port.onmessage = ({ data }) => {
    if (humming !== session) return;
    chunks.push(data); heard += data.length; tick++;
    const rms = Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length);
    if (started < 0) {
      if (tick < 5 || rms < Math.max(.006, floor * 3)) { floor = tick < 5 ? Math.max(floor, rms) : floor * .9 + rms * .1; return; }
      started = heard - data.length;
      clearTimeout(timer);
      timer = setTimeout(() => session.finish(), SECONDS * 1000 + 300);
      say('status', `Cutting. It stops by itself after ${SECONDS} seconds.`);
    }
    // The last moment of sound, enough for the columns that just became complete
    const keep = Math.round(audio.sampleRate * .25), joined = new Float32Array(Math.min(keep, tail.length) + data.length);
    joined.set(tail.subarray(Math.max(0, tail.length - keep))); joined.set(data, joined.length - data.length);
    tail = joined;
    const x = toMono16k([tail], audio.sampleRate), offset = (heard - started - tail.length) / audio.sampleRate * SR;
    for (; col < COLS; col++) {
      const centre = (col + .5) * SR / RATE - offset;
      if (centre > x.length - 380) break;
      const loud = loudness(x, centre);
      peak = Math.max(peak, loud);
      const best = loud > peak * .05 ? candidates(x, centre)[0] : null;
      if (!best) continue;
      let p = best.midi;
      while (p > HIGH) p -= 12;
      while (p < LOW) p += 12;
      live.pitch[col] = p;
      live.level[col] = Math.max(0, 1 + 20 * Math.log10(loud / peak) / RANGE_DB);
    }
    $('art').innerHTML = cardSVG(live);
    placeNeedle(Math.min(col, COLS - 1));
  };
  $('tune').textContent = '';
  for (const b of $('presets').children) b.setAttribute('aria-pressed', 'false');
  live.title = $('title').value = 'My tune';
  $('art').innerHTML = cardSVG(live);
}

/* ---------- Paper in ---------- */
let worker = null, asked = 0;
const waiting = new Map();
function read(pixels) {
  if (!worker) {
    worker = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { waiting.get(data.id)?.resolve(data.result); waiting.delete(data.id); };
    worker.onerror = () => { for (const w of waiting.values()) w.reject(new Error('reader')); waiting.clear(); worker = null; };
  }
  return new Promise((resolve, reject) => {
    waiting.set(++asked, { resolve, reject });
    worker.postMessage({ id: asked, rgba: pixels.data, width: pixels.width, height: pixels.height }, [pixels.data.buffer]);
  });
}

const scratch = document.createElement('canvas');
function grab(source, w, h, canvas = scratch) {
  const k = Math.min(1, 2600 / Math.max(w, h));
  canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); // a transparent PNG is paper, not ink
  g.drawImage(source, 0, 0, canvas.width, canvas.height);
  return g.getImageData(0, 0, canvas.width, canvas.height);
}

function outline(corners, w, h) {
  $('found').setAttribute('viewBox', `0 0 ${w} ${h}`);
  $('found').innerHTML = corners ? `<polygon points="${corners.map(c => c.map(v => v.toFixed(1)).join()).join(' ')}"/>` : '';
}

function heardFromPaper(next) {
  say('read-status', '');
  show('card');
  setCard(next);
  say('status', 'Read from the paper. This is what the line says.');
  play();
  $('play').focus({ preventScroll: true });
}

function stopCamera() {
  if (!camera) return;
  camera.stream?.getTracks().forEach(t => t.stop());
  camera = null;
  $('video').srcObject = null; $('video').hidden = true; $('view-empty').hidden = false;
  outline(null, 1, 1);
  pressed('camera', false); $('camera').textContent = 'Start camera';
}

$('camera').onclick = async () => {
  if (camera) { stopCamera(); say('read-status', 'Camera off.'); return; }
  const session = camera = {}, video = $('video');
  wake();
  pressed('camera', true); $('camera').textContent = 'Stop camera';
  say('read-status', 'Waiting for the camera…');
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotSupportedError');
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    if (camera !== session) { stream.getTracks().forEach(t => t.stop()); return; }
    session.stream = stream;
    video.srcObject = stream;
    await video.play();
  } catch (error) {
    if (camera !== session) return;
    stopCamera();
    say('read-status', error.name === 'NotAllowedError' ? 'Camera access was denied. Take a photo of the card and open it instead.'
      : error.name === 'NotFoundError' ? 'No camera found. Open a photo of the card instead.' : 'The camera isn’t available here. Open a photo of the card instead.', 'warn');
    return;
  }
  $('photo').hidden = true; $('view-empty').hidden = true; video.hidden = false;
  const LOOKING = 'Looking for the four corner records…';
  say('read-status', LOOKING);
  let last = null;
  while (camera === session) {
    let got = null;
    if (video.videoWidth) {
      const pixels = grab(video, video.videoWidth, video.videoHeight), { width, height } = pixels;
      try { got = await read(pixels); } catch { if (camera === session) { stopCamera(); say('read-status', 'The reader stopped. Reload the page and try again.', 'error'); } return; }
      if (camera !== session) return;
      outline(got?.edge, width, height);
    }
    const text = got ? 'Found it. Hold still…' : LOOKING;
    if ($('read-status').textContent !== text) say('read-status', text);
    // Two looks in a row have to tell the same tune
    if (got && last && agree(got.card, last)) return heardFromPaper(got.card);
    last = got?.card ?? null;
    await new Promise(r => setTimeout(r, 120));
  }
};

$('photo-file').onchange = async ({ target }) => {
  const file = target.files[0];
  target.value = '';
  if (!file) return;
  stopCamera(); wake();
  say('read-status', 'Looking at the photo…');
  const url = URL.createObjectURL(file), img = new Image();
  try {
    img.src = url;
    await img.decode();
  } catch {
    say('read-status', 'This browser can’t open that picture. Try a JPEG or PNG.', 'error');
    return;
  } finally { URL.revokeObjectURL(url); }
  try {
    const pixels = grab(img, img.naturalWidth, img.naturalHeight, $('photo')), { width, height } = pixels;
    $('photo').hidden = false; $('view-empty').hidden = true;
    const got = await read(pixels);
    outline(got?.edge, width, height);
    if (view !== 'read') return;
    if (got && got.card.level.some(l => l > 0)) heardFromPaper(got.card);
    else say('read-status', got ? 'That card is blank.' : 'No card found. All four corner records have to be in the picture and in focus.', 'warn');
  } catch { say('read-status', 'Couldn’t read that picture. Try a smaller one.', 'error'); }
};

/* ---------- Controls ---------- */
for (const [id, name] of PRESETS) {
  const b = document.createElement('button');
  b.type = 'button'; b.dataset.id = id; b.textContent = name;
  b.onclick = () => { humming?.cancel(); show('card'); setCard(preset(id), id); say('status', ''); $('card').scrollIntoView({ block: 'nearest' }); };
  $('presets').append(b);
}
$('play').onclick = () => { if (voice) stop(); else { say('status', ''); play(); } };
$('hum').onclick = hum;
$('view-card').onclick = () => show('card');
$('view-read').onclick = () => show('read');
$('title').oninput = ({ target }) => { card = { ...card, title: target.value }; draw(); };

function paperSize(sheet) {
  pressed('on-sheet', sheet); pressed('on-a6', !sheet);
  $('paper').classList.toggle('sheet', sheet);
  $('page-size').textContent = `@page { size: ${sheet ? 'auto' : '148mm 105mm'}; margin: 0; }`;
  draw();
}
$('on-sheet').onclick = () => paperSize(true);
$('on-a6').onclick = () => paperSize(false);
$('print').onclick = () => { humming?.cancel(); stop(); print(); };
$('svg').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([cardSVG(card)], { type: 'image/svg+xml' }));
  a.download = `phonograph-card-${(card.title.toLowerCase().normalize('NFKD').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')) || 'tune'}.svg`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
addEventListener('pagehide', () => { humming?.cancel(); stopCamera(); stop(); });

setCard(card, 'ode');
// The address printed on the card opens straight on the reader
const follow = () => { if (location.hash === '#read') show('read'); };
addEventListener('hashchange', follow);
follow();

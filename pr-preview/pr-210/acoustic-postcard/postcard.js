import {decodeClap, renderPostcard} from './sound.js';

const el = id => document.getElementById(id);
const player = new Audio();
player.preload = 'auto';
let postcard;
let url;
let clap;
let recording;
let rendering = true;
const micAvailable = !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

function controls() {
  const busy = rendering || !!recording;
  el('play').disabled = !postcard || busy;
  el('capture').disabled = !micAvailable || rendering || !postcard;
  el('capture').textContent = recording ? 'Cancel capture' : clap ? 'Retake clap' : 'Capture a clap';
  el('remove').hidden = !clap;
  el('remove').disabled = busy;
  el('share').disabled = busy;
  if (postcard && !busy) {
    el('download').href = url;
    el('download').download = postcard.file.name;
    el('download').removeAttribute('aria-disabled');
  } else {
    el('download').removeAttribute('href');
    el('download').setAttribute('aria-disabled', 'true');
  }
}

function timestamp(seconds) {
  return '0:' + String(Math.floor(seconds)).padStart(2, '0');
}

function showPosition() {
  if (!postcard) return;
  const time = player.currentTime;
  const index = postcard.starts.findLastIndex(start => time >= start);
  const active = !player.paused && !player.ended;
  document.querySelectorAll('.rooms li').forEach((tile, i) => tile.classList.toggle('current', active && i === index));
  el('progress').style.transform = 'scaleX(' + Math.min(1, time / postcard.duration) + ')';
  el('clock').textContent = timestamp(time) + ' / ' + timestamp(postcard.duration);
  el('play').textContent = active ? 'Pause' : player.ended ? 'Replay postcard' : time ? 'Resume' : 'Play postcard';
  el('play').classList.toggle('playing', active);
  const status = active ? postcard.stops[index].name : player.ended ? 'Postcard complete' : time ? 'Paused' : postcard.stops.length + ' rooms';
  if (el('playing').textContent !== status) el('playing').textContent = status;
}

for (const event of ['playing', 'pause', 'ended', 'timeupdate']) player.addEventListener(event, showPosition);
el('play').onclick = async () => {
  if (!player.paused) return player.pause();
  try { await player.play(); }
  catch { el('playing').textContent = 'Playback failed. Try downloading the WAV.'; }
};

async function updatePostcard(response) {
  rendering = true;
  controls();
  player.pause();
  try {
    const next = await renderPostcard(response);
    const nextUrl = URL.createObjectURL(next.file);
    player.src = nextUrl;
    if (url) URL.revokeObjectURL(url);
    url = nextUrl;
    postcard = next;
    clap = response;
    el('share').hidden = !(navigator.share && navigator.canShare?.({files: [next.file]}));
    el('export-status').textContent = '';
    showPosition();
  } finally {
    rendering = false;
    controls();
  }
}

el('share').onclick = async () => {
  try {
    await navigator.share({files: [postcard.file], title: 'Wish You Could Hear This Room'});
    el('export-status').textContent = 'Postcard shared.';
  } catch (error) {
    if (error.name !== 'AbortError') el('export-status').textContent = 'Sharing is unavailable. Download the WAV to send it.';
  }
};

// The capture waits for the clap itself instead of a fixed window that starts with the prompt.
// A prompt read by a screen reader, or a slow reaction, used to eat into that window.
const TAIL_MS = 1600;      // keep recording this long after the clap so the reflections are captured
const GIVE_UP_MS = 10000;  // stop listening if no clap arrives

function releaseMic(session) {
  clearTimeout(session.timer);
  clearInterval(session.listen);
  if (session.recorder?.state === 'recording') session.recorder.stop();
  session.stream?.getTracks().forEach(track => track.stop());
  if (session.ctx && session.ctx.state !== 'closed') session.ctx.close().catch(() => {});
}

// Watch the live input and call onClap at the first sharp peak well above the room's noise floor.
function listenForClap(session, onClap) {
  const ctx = session.ctx;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  ctx.createMediaStreamSource(session.stream).connect(analyser);
  const frame = new Float32Array(analyser.fftSize);
  const started = performance.now();
  let floor = 0;
  session.listen = setInterval(() => {
    analyser.getFloatTimeDomainData(frame);
    let peak = 0;
    for (const v of frame) peak = Math.max(peak, Math.abs(v));
    const settling = performance.now() - started < 250;
    if (settling || peak < floor * 2) floor = Math.max(floor * .95, peak);
    if (!settling && peak > Math.max(.06, floor * 8)) { clearInterval(session.listen); onClap(); }
  }, 20);
}

function cancelCapture() {
  const session = recording;
  if (!session) return;
  recording = null;
  releaseMic(session);
  el('capture-status').textContent = 'Capture canceled.';
  controls();
}

async function capture() {
  if (recording) return cancelCapture();
  player.pause();
  // Created inside the click so Safari lets it run; it only listens, nothing is played through it
  const session = {ctx: new AudioContext()};
  recording = session;
  controls();
  el('capture-status').textContent = 'Waiting for microphone permission…';
  try {
    session.stream = await navigator.mediaDevices.getUserMedia({audio: {
      channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false
    }});
    if (recording !== session) return;
    const recorder = new MediaRecorder(session.stream);
    session.recorder = recorder;
    const chunks = [];
    const blob = await new Promise((resolve, reject) => {
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = () => reject(new Error('Microphone capture failed. Try again.'));
      recorder.onstop = () => resolve(new Blob(chunks, {type: recorder.mimeType}));
      recorder.onstart = () => {
        if (recording !== session) return;
        el('capture-status').textContent = 'Listening. Clap once whenever you’re ready.';
        session.ctx.resume().catch(() => {});
        session.timer = setTimeout(() => { session.noClap = true; releaseMic(session); }, GIVE_UP_MS);
        listenForClap(session, () => {
          clearTimeout(session.timer);
          el('capture-status').textContent = 'Got it. Let the room go quiet…';
          session.timer = setTimeout(() => releaseMic(session), TAIL_MS);
        });
      };
      recorder.start();
    });
    if (recording !== session) return;
    releaseMic(session);
    if (session.noClap) throw new Error('No clap came through. Try again a little closer to the microphone.');
    el('capture-status').textContent = 'Listening for the reflections…';
    const response = await decodeClap(blob);
    if (recording !== session) return;
    await updatePostcard(response);
    el('capture-status').textContent = 'Your room is the fourth stop on this postcard.';
  } catch (error) {
    if (recording === session) {
      el('capture-status').textContent = error.name === 'NotAllowedError'
        ? 'Microphone access was denied. You can still play and send the three demo rooms.'
        : error.name === 'NotFoundError' ? 'No microphone found. Connect one to capture your room.'
        : error instanceof Error && error.name === 'Error' ? error.message : 'Couldn’t read the microphone audio. Try again.';
    }
  } finally {
    releaseMic(session);
    if (recording === session) recording = null;
    controls();
  }
}

el('capture').onclick = capture;
el('remove').onclick = async () => {
  try {
    await updatePostcard(null);
    el('capture-status').textContent = 'Your room was removed.';
  } catch { el('capture-status').textContent = 'Couldn’t rebuild the postcard. Try again.'; }
};
window.addEventListener('pagehide', () => { cancelCapture(); player.pause(); });
if (!micAvailable) el('capture-status').textContent = 'Clap capture needs a microphone and a browser with recording support on HTTPS or localhost.';
updatePostcard(null).catch(() => { el('playing').textContent = 'Couldn’t prepare the audio. Reload to retry.'; });

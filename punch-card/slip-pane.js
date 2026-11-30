let slipRequest = 0, slipBeats = [], slipBus, slipTimer;
function stopSlipPlayback() {
  clearTimeout(slipTimer);
  slipBus?.disconnect(); slipBus = null;
  $('slip-play').textContent = 'Play rhythm';
}
function playSlip() {
  if (slipBus) { stopSlipPlayback(); return; }
  ensureAudio();
  slipBus = actx.createGain(); slipBus.connect(liveBus);
  const beat = 60 / state.bpm, start = actx.currentTime + .04;
  slipBeats.forEach((hit, i) => {
    if (hit) pluckTine(actx, slipBus, livePluckNoise, 72, start + i * beat);
  });
  $('slip-play').textContent = 'Stop rhythm';
  slipTimer = setTimeout(stopSlipPlayback, (3 * beat + 1.5) * 1000);
}

function beginSlipRead() {
  stopSlipPlayback();
  $('slip-result').hidden = true;
  slipBeats = [];
  return ++slipRequest;
}
function showSlip(source, w, h) {
  const photo = document.createElement('canvas'), scale = Math.min(1, 1600 / Math.max(w, h));
  photo.width = Math.max(1, Math.round(w * scale)); photo.height = Math.max(1, Math.round(h * scale));
  const ctx = photo.getContext('2d');
  ctx.fillStyle = 'white'; ctx.fillRect(0, 0, photo.width, photo.height);
  ctx.drawImage(source, 0, 0, photo.width, photo.height);
  const image = ctx.getImageData(0, 0, photo.width, photo.height);
  const { beats, project } = readSlip(image);
  const preview = $('slip-preview');
  preview.width = SlipRhythm.width; preview.height = SlipRhythm.height;
  const p = preview.getContext('2d'), out = p.createImageData(preview.width, preview.height);
  for (let y = 0; y < preview.height; y++) for (let x = 0; x < preview.width; x++) {
    const [sx, sy] = project(x, y).map(Math.round);
    const i = 4 * (y * preview.width + x), j = 4 * (sy * photo.width + sx);
    if (sx >= 0 && sx < photo.width && sy >= 0 && sy < photo.height) out.data.set(image.data.subarray(j, j + 4), i);
  }
  p.putImageData(out, 0, 0);
  slipBeats = beats;
  $('slip-beats').replaceChildren(...beats.map((hit, i) => {
    const li = document.createElement('li');
    li.textContent = (i + 1) + (hit ? ' · Play' : ' · Rest');
    return li;
  }));
  $('slip-play').disabled = !beats.some(Boolean);
  $('slip-result').hidden = false;
  setStatus($('slip-play').disabled ? 'Three rests. Shade a circle to add a note, then read the margin again.' : 'Rhythm ready at ' + state.bpm + ' BPM.');
}

$('slip-cam').onclick = toggleCam;
$('slip-capture').onclick = () => {
  beginSlipRead();
  try { showSlip(video, video.videoWidth, video.videoHeight); stopCam(); }
  catch (err) { setStatus(err.message, true); }
};
$('slip-choose').onclick = () => $('slip-file').click();
$('slip-file').onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  e.target.value = '';
  stopCam();
  const request = beginSlipRead(), url = URL.createObjectURL(file);
  setStatus('Reading photo…');
  try {
    const img = new Image(); img.src = url;
    try { await img.decode(); }
    catch { throw new Error('This photo could not be opened. Try a JPEG or PNG.'); }
    if (request === slipRequest) showSlip(img, img.naturalWidth, img.naturalHeight);
  } catch (err) { if (request === slipRequest) setStatus(err.message, true); }
  finally { URL.revokeObjectURL(url); }
};
$('slip-play').onclick = playSlip;
if (new URLSearchParams(location.search).get('mode') === 'slip') setMode('slip');

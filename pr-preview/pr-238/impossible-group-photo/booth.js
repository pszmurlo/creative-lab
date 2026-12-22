const $ = id => document.getElementById(id);
const preview = $('preview');
const ctx = preview.getContext('2d');
const video = $('live');
const {width, height} = preview;
const sample = new Image();
sample.src = 'sample.webp';

let size = 2;
let poses = [];
let mediaRequest = 0;
let stream;
let ready = false;

function show(section) {
  for (const id of ['home', 'booth', 'result']) $(id).hidden = id !== section;
  $('status').textContent = '';
}

function stopCamera() {
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  video.srcObject = null;
  video.hidden = true;
}

function paint(source, mirror = false) {
  const w = source.videoWidth || source.naturalWidth;
  const h = source.videoHeight || source.naturalHeight;
  const scale = Math.max(width / w, height / h);
  ctx.save();
  if (mirror) {
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
  }
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, (width - w * scale) / 2, (height - h * scale) / 2, w * scale, h * scale);
  ctx.restore();
}

function setReady(value) {
  ready = value;
  $('capture').disabled = !value;
}

function focusTitle(id) {
  $(id).focus({preventScroll:true});
  window.scrollTo(0, 0);
}

async function beginTurn() {
  const request = ++mediaRequest;
  stopCamera();
  const index = poses.length;
  show('booth');
  $('turn-count').textContent = 'Person ' + (index + 1) + ' of ' + size;
  $('turn-title').textContent = index ? 'Meet the edge.' : 'Strike a pose.';
  $('direction').textContent = index
    ? 'Line up with the sliver on the left. Use your camera, upload a photo, or seal the staged sample.'
    : 'Reach toward the right edge for the next person. Use your camera, upload a photo, or seal the staged sample.';
  $('sources').hidden = $('capture').hidden = $('frame-holder').hidden = false;
  $('next').hidden = $('save-file').hidden = $('closed').hidden = true;
  $('sliver').hidden = index === 0;
  if (index) {
    const edge = $('sliver');
    // Copy only the last tenth into the viewfinder; the sealed frame stays off-screen.
    edge.getContext('2d').drawImage(poses[index - 1], width - edge.width, 0, edge.width, height, 0, 0, edge.width, height);
  }
  $('frame-count').textContent = 'Frame 0' + (index + 1) + ' / 0' + size;
  focusTitle('turn-title');
  await loadSample(request);
}

// The staged sample: a pre-cut quarter of sample.webp, so its poses always meet the sliver.
async function loadSample(request = ++mediaRequest) {
  stopCamera();
  ctx.clearRect(0, 0, width, height);
  $('source-name').textContent = 'Loading staged sample';
  setReady(false);
  try {
    await sample.decode();
    if (request !== mediaRequest) return;
    const quarter = sample.naturalWidth / 4;
    ctx.drawImage(sample, poses.length * quarter, 0, quarter, sample.naturalHeight, 0, 0, width, height);
    $('source-name').textContent = 'Staged sample';
    setReady(true);
  } catch {
    if (request === mediaRequest) $('source-name').textContent = 'Choose camera or photo';
  }
}
$('use-sample').onclick = () => { $('status').textContent = ''; loadSample(); };

$('start').onclick = () => {
  size = Number(document.querySelector('[name=size]:checked').value);
  poses = [];
  beginTurn();
};

$('camera').onclick = async () => {
  const request = ++mediaRequest;
  $('status').textContent = 'Opening camera…';
  try {
    const opened = await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'}, audio:false});
    if (request !== mediaRequest) {
      opened.getTracks().forEach(track => track.stop());
      return;
    }
    stopCamera();
    stream = opened;
    video.srcObject = stream;
    await video.play();
    if (request !== mediaRequest) return;
    video.hidden = false;
    $('source-name').textContent = 'Live camera';
    $('status').textContent = '';
    setReady(true);
    stream.getVideoTracks()[0].onended = () => {
      if (stream !== opened) return;
      // The preview canvas still holds whatever was there before the camera opened, so sealing
      // now would capture a stale frame. Block it until a new source is chosen.
      ++mediaRequest;
      stopCamera();
      ctx.clearRect(0, 0, width, height);
      setReady(false);
      $('source-name').textContent = 'Camera disconnected';
      $('status').textContent = 'The camera disconnected. Reconnect it, upload a photo, or use the staged sample.';
    };
  } catch {
    if (request !== mediaRequest) return;
    stopCamera();
    $('status').textContent = 'Camera unavailable. Upload a photo or use the staged sample.';
  }
};

$('upload').onclick = () => $('photo').click();
$('photo').onchange = async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const request = ++mediaRequest;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (request !== mediaRequest) return;
    stopCamera();
    paint(img);
    setReady(true);
    $('source-name').textContent = 'Uploaded photo';
    $('status').textContent = '';
  } catch {
    if (request === mediaRequest) $('status').textContent = 'That image could not be opened. Try a JPEG or PNG.';
  } finally {
    URL.revokeObjectURL(url);
  }
};

$('capture').onclick = () => {
  if (!ready) return;
  const live = stream?.getVideoTracks()[0];
  if (!video.hidden && (!video.videoWidth || live?.readyState !== 'live')) {
    $('status').textContent = 'The camera has no picture yet. Wait a moment, or upload a photo.';
    return;
  }
  ++mediaRequest;
  if (!video.hidden) paint(video, true);
  stopCamera();
  const frame = document.createElement('canvas');
  frame.width = width;
  frame.height = height;
  frame.getContext('2d').drawImage(preview, 0, 0);
  poses.push(frame);
  ctx.clearRect(0, 0, width, height);
  setReady(false);

  const complete = poses.length === size;
  $('turn-title').textContent = complete ? 'Ready to unfold.' : 'Pass it on.';
  $('direction').textContent = complete ? 'Everyone is in. Open the strip together.'
    : size === 2 ? 'Pass this device, or send the handoff file to your partner. Have them open it in this booth to add their pose.'
    : 'Hand the device to the next person. They’ll see just the edge of your pose.';
  $('source-name').textContent = 'Pose sealed';
  $('sources').hidden = $('capture').hidden = $('frame-holder').hidden = true;
  $('next').hidden = $('closed').hidden = false;
  $('save-file').hidden = complete || size !== 2;
  $('next').textContent = complete ? 'Unfold portrait →' : 'Start next pose →';
  $('status').textContent = '';
  focusTitle('turn-title');
};

$('next').onclick = () => {
  if (poses.length < size) return beginTurn();
  const portrait = $('portrait');
  portrait.replaceChildren();
  poses.forEach((frame, i) => {
    const panel = document.createElement('div');
    panel.className = 'panel';
    panel.style.setProperty('--index', i);
    const label = document.createElement('span');
    label.className = 'frame-label';
    label.textContent = 'Frame 0' + (i + 1);
    // Use the captured pixels directly. Printing need not wait for images to decode.
    frame.setAttribute('role', 'img');
    frame.setAttribute('aria-label', 'Pose ' + (i + 1));
    const fold = document.createElement('span');
    fold.className = 'fold-label';
    fold.textContent = i === size - 1 ? '' : (i % 2 ? 'Valley' : 'Mountain') + ' ' + (i + 1) + ' ↗';
    panel.append(label, frame, fold);
    portrait.append(panel);
  });
  show('result');
  focusTitle('result-title');
};

$('save-file').onclick = () => {
  const data = {format:'impossible-group-photo/1', pose:poses[0].toDataURL('image/jpeg', .88)};
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], {type:'application/octet-stream'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'impossible-group-photo.pose';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  $('status').textContent = 'Send the .pose file and this booth’s web address to your partner. The file contains your first photo.';
};

$('open-file').onclick = () => $('handoff-file').click();
$('handoff-file').onchange = async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const request = ++mediaRequest;
  try {
    if (file.size > 2_000_000) throw new Error();
    const data = JSON.parse(await file.text());
    if (data?.format !== 'impossible-group-photo/1' || typeof data.pose !== 'string' ||
        !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(data.pose)) throw new Error();
    const img = new Image();
    img.src = data.pose;
    await img.decode();
    if (img.naturalWidth !== width || img.naturalHeight !== height) throw new Error();
    if (request !== mediaRequest) return;
    size = 2;
    // Normalize to the same canvas representation used by local captures and the print strip.
    const frame = document.createElement('canvas');
    frame.width = width;
    frame.height = height;
    frame.getContext('2d').drawImage(img, 0, 0);
    poses = [frame];
    beginTurn();
  } catch {
    if (request === mediaRequest) $('status').textContent = 'This file could not be opened. Choose a .pose handoff downloaded from this booth.';
  }
};

$('print').onclick = () => window.print();
$('restart').onclick = () => {
  poses = [];
  $('portrait').replaceChildren();
  show('home');
  $('start').focus();
};
window.addEventListener('pagehide', () => {
  ++mediaRequest;
  if (!video.hidden && video.videoWidth) {
    paint(video, true);
    $('source-name').textContent = 'Still preview';
  }
  stopCamera();
});

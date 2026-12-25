'use strict';
const $ = id => document.getElementById(id);
const MAX_BYTES = 50 * 1024 * 1024;
const WIDTH = 360, HEIGHT = 220;
// One printed leaf, in mm: a margin for the clip, then the picture near the edge your thumb lets go of
const LEAF = { w: 95, h: 50, bind: 19, art: 72, top: 3 };
const COLS = 2, ROWS = 5, PER_SHEET = COLS * ROWS;
const FLICK_MS = 80; // about how fast leaves leave a thumb
let frames = [], current = 0, timer = null, generation = 0, description = '', source = null;
const canvas = document.createElement('canvas');
canvas.width = WIDTH; canvas.height = HEIGHT;
const ctx = canvas.getContext('2d', { willReadFrequently: true });

function frameFrom(source, width, height) {
  if (!width || !height) throw new Error('The media has no image dimensions.');
  const scale = Math.max(WIDTH / width, HEIGHT / height);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.drawImage(source, (WIDTH - width * scale) / 2, (HEIGHT - height * scale) / 2, width * scale, height * scale);
  const pixels = ctx.getImageData(0, 0, WIDTH, HEIGHT);
  // Ordered dithering uses bounded pixel values and needs no error buffer.
  const matrix = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    const i = (y * WIDTH + x) * 4, a = pixels.data[i + 3] / 255;
    const gray = (pixels.data[i] * .299 + pixels.data[i + 1] * .587 + pixels.data[i + 2] * .114) * a + 255 * (1 - a);
    const ink = gray > (matrix[(y % 4) * 4 + x % 4] + .5) * 16 ? 255 : 0;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = ink; pixels.data[i + 3] = 255;
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL('image/png');
}

function stop() {
  clearInterval(timer); timer = null;
  $('play').textContent = 'Play preview';
}
function show(index) {
  current = index;
  const leaf = `Leaf ${index + 1} of ${frames.length}`;
  $('preview').src = frames[index];
  $('leaf-no').textContent = index + 1;
  $('preview-label').textContent = leaf;
  $('flick').value = index + 1;
  $('flick').setAttribute('aria-valuetext', leaf);
  $('book').style.setProperty('--rest', (frames.length - 1 - index) / frames.length);
}
function display(next, message, text) {
  if (!next.length) throw new Error('No frames could be extracted.');
  stop(); frames = next; description = text;
  $('print').disabled = false;
  $('preview').alt = description;
  $('flick').max = frames.length;
  $('status').textContent = message;
  show(0); buildPrint();
}
function sample() {
  generation++; source = null;
  // One leap for every ten leaves, so a thicker book is a longer trip and not a slower ball
  const next = [], count = Number($('count').value), leaps = count / 10;
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.strokeStyle = '#111'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(20, 180); ctx.lineTo(340, 180); ctx.stroke();
    const x = 45 + i / (count - 1) * 270, y = 157 - Math.abs(Math.sin(i / (count - 1) * Math.PI * leaps)) * 115;
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(x, y, 22, 0, Math.PI * 2); ctx.fill();
    next.push(canvas.toDataURL('image/png'));
  }
  display(next, `Sample ready: a ball crosses the page in ${leaps} leaps.`, 'Sample animation: a ball leaps across the page.');
}
function waitEvent(target, event, timeout = 10000) {
  return new Promise((resolve, reject) => {
    const done = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error('The browser could not decode this media.')); };
    const clock = setTimeout(() => { cleanup(); reject(new Error('Media decoding timed out. Try another file.')); }, timeout);
    function cleanup() { clearTimeout(clock); target.removeEventListener(event, done); target.removeEventListener('error', fail); }
    target.addEventListener(event, done, { once: true }); target.addEventListener('error', fail, { once: true });
  });
}
// 'seeked' can come before the new picture can be drawn (iPhone Safari), so wait for the picture itself as well.
// No picture comes when the seek lands on the frame already showing, hence the time limit.
async function seek(video, time) {
  const seeked = waitEvent(video, 'seeked');
  const shown = video.requestVideoFrameCallback ? new Promise(resolve => video.requestVideoFrameCallback(resolve)) : null;
  video.currentTime = time;
  await seeked;
  if (shown) await Promise.race([shown, new Promise(resolve => setTimeout(resolve, 100))]);
}
async function videoFrames(file, count) {
  const video = document.createElement('video'), url = URL.createObjectURL(file);
  try {
    video.muted = true; video.preload = 'auto'; video.playsInline = true;
    const loaded = waitEvent(video, 'loadeddata'); video.src = url; video.load();
    video.play().catch(() => {}); // an iPhone may load no picture until the video plays
    await loaded; video.pause();
    if (!Number.isFinite(video.duration) || video.duration <= 0 || video.duration > 60) throw new Error('Choose a video between 0 and 60 seconds long.');
    if (!video.videoWidth || !video.videoHeight) throw new Error('The video has no image frames.');
    const result = [];
    for (let i = 0; i < count; i++) {
      const time = Math.min(video.duration * i / count, Math.max(0, video.duration - .001));
      if (Math.abs(video.currentTime - time) > .0001) await seek(video, time);
      result.push(frameFrom(video, video.videoWidth, video.videoHeight));
    }
    return result;
  } finally { video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); }
}
// A short loop repeats whole, as many times as fits; a long one is sampled evenly
function plan(frameCount, count) {
  if (frameCount < 2) throw new Error('This GIF does not contain an animated sequence.');
  const total = Math.min(count, frameCount);
  return { picks: Array.from({ length: total }, (_, i) => Math.floor(i * frameCount / total)), loops: Math.floor(count / total) };
}
async function gifFrames(file, count) {
  const data = await file.arrayBuffer(), result = [];
  let loops;
  if ('ImageDecoder' in window && await ImageDecoder.isTypeSupported('image/gif')) {
    const decoder = new ImageDecoder({ data, type: 'image/gif' });
    try {
      await decoder.tracks.ready;
      const todo = plan(decoder.tracks.selectedTrack?.frameCount ?? 0, count);
      loops = todo.loops;
      for (const frameIndex of todo.picks) {
        const { image } = await decoder.decode({ frameIndex });
        try { result.push(frameFrom(image, image.displayWidth, image.displayHeight)); } finally { image.close(); }
      }
    } finally { decoder.close(); }
  } else { // Safari before 27.3
    const gif = GifFrames.open(new Uint8Array(data)), todo = plan(gif.count, count);
    loops = todo.loops;
    const page = Object.assign(document.createElement('canvas'), { width: gif.width, height: gif.height }), picture = page.getContext('2d');
    let n = 0, rested = performance.now();
    for (const rgba of gif.frames()) {
      if (n++ === todo.picks[result.length]) {
        picture.putImageData(new ImageData(rgba, gif.width, gif.height), 0, 0);
        result.push(frameFrom(page, gif.width, gif.height));
        if (result.length === todo.picks.length) break;
      }
      if (performance.now() - rested > 50) { await new Promise(resolve => setTimeout(resolve)); rested = performance.now(); } // a big GIF must not freeze the page
    }
  }
  return Array.from({ length: loops }, () => result).flat();
}
async function load(file) {
  if (!file) return;
  const token = ++generation, count = Number($('count').value);
  $('print').disabled = true;
  $('status').textContent = 'Extracting frames locally…';
  try {
    if (!file.size || file.size > MAX_BYTES) throw new Error('Choose a non-empty file no larger than 50 MB.');
    const gif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
    if (!gif && !file.type.startsWith('video/')) throw new Error('Choose a video or an animated GIF.');
    const next = gif ? await gifFrames(file, count) : await videoFrames(file, count);
    if (token !== generation) return;
    source = file;
    const why = next.length < count ? `, as many whole loops of this GIF as fit in ${count}` : '';
    display(next, `${next.length} leaves ready${why}. Images are cropped to fit.`, `Frame from ${file.name}, cropped to fit.`);
  } catch (error) {
    if (token === generation) {
      $('status').textContent = `Could not make a flipbook: ${error.message} The previous one is still here.`;
      $('print').disabled = false;
    }
  }
}

/* Every leaf is printed on one side and only ever seen from the front, so each flick lands on the next frame.
   Leaves run through the pile of sheets, not across one sheet: stack the sheets, cut them together,
   and each small pile is already in order. */
function buildPrint() {
  const letter = $('paper').value === 'Letter', pw = letter ? 215.9 : 210, ph = letter ? 279.4 : 297;
  document.documentElement.style.setProperty('--pw', `${pw}mm`);
  document.documentElement.style.setProperty('--ph', `${ph}mm`);
  $('pagesize').textContent = `@page { size: ${pw}mm ${ph}mm; margin: 0; }`;
  const sheets = Math.ceil(frames.length / PER_SHEET), gw = COLS * LEAF.w, gh = ROWS * LEAF.h;
  const left = (pw - gw) / 2, top = (ph - gh) / 2 - 1, bar = top + gh + 7, artH = LEAF.art * HEIGHT / WIDTH;
  let cuts = '';
  for (let c = 0; c <= COLS; c++) cuts += `M${left + c * LEAF.w} ${top - 3}v${gh + 6}`;
  for (let r = 0; r <= ROWS; r++) cuts += `M${left - 3} ${top + r * LEAF.h}h${gw + 6}`;
  const pages = [];
  for (let sheet = 0; sheet < sheets; sheet++) {
    const leaves = [];
    let art = '';
    for (let place = 0; place < PER_SHEET; place++) {
      const n = place * sheets + sheet + 1;
      if (n > frames.length) continue;
      const x = left + place % COLS * LEAF.w, y = top + Math.floor(place / COLS) * LEAF.h;
      leaves.push(n);
      art += `<image href="${frames[n - 1]}" x="${x + LEAF.bind}" y="${y + LEAF.top}" width="${LEAF.art}" height="${artH}"/><text x="${x + 4}" y="${y + 8}" font-size="4">${n}</text>`;
    }
    pages.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${pw} ${ph}" role="img" aria-label="Sheet ${sheet + 1} of ${sheets}: leaves ${leaves.join(', ')}">
      <text x="${left}" y="${top - 5}" font-size="3">FLIPBOOK / SHEET ${sheet + 1} OF ${sheets} / ONE SIDE ONLY</text>${art}
      <path d="${cuts}" fill="none" stroke="#999" stroke-width=".15"/>
      <path d="M${left} ${bar - 2}v4m0 -2h50m0 -2v4" fill="none" stroke="#000" stroke-width=".3"/><text x="${left + 53}" y="${bar + 1}" font-size="3">50 MM / PRINT AT 100%</text></svg>`);
  }
  $('print-sheets').innerHTML = pages.map(svg => `<div class="print-page">${svg}</div>`).join('');
  $('sheets').innerHTML = pages.map(svg => `<li class="frame">${svg}</li>`).join('');
  $('stage-count').textContent = `${frames.length} leaves / ${sheets} ${sheets === 1 ? 'sheet' : 'sheets'}`;
}
$('upload').addEventListener('change', event => { load(event.target.files[0]); event.target.value = ''; });
$('sample').addEventListener('click', sample);
$('count').addEventListener('change', () => { source ? load(source) : sample(); });
$('paper').addEventListener('change', buildPrint);
$('print').addEventListener('click', () => { stop(); buildPrint(); window.print(); });
$('play').addEventListener('click', () => {
  if (timer) { stop(); return; }
  $('play').textContent = 'Pause preview';
  timer = setInterval(() => show((current + 1) % frames.length), FLICK_MS);
});
$('flick').addEventListener('input', event => { stop(); show(event.target.valueAsNumber - 1); });
sample();

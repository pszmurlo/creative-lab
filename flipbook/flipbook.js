'use strict';
const $ = id => document.getElementById(id);
const MAX_BYTES = 50 * 1024 * 1024;
const WIDTH = 360, HEIGHT = 220;
let frames = [], current = 0, timer = null, generation = 0, description = '';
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
  $('play').textContent = 'Play preview'; $('play').setAttribute('aria-pressed', 'false');
}
function show(index) {
  current = index;
  $('preview').src = frames[index];
  $('preview').alt = `Page ${index + 1} of ${frames.length}. ${description}`;
  $('preview-label').textContent = `Page ${index + 1} of ${frames.length}`;
  $('stage-count').textContent = `${frames.length} PAGES`;
  [...$('strip').children].forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
}
function display(next, message, text) {
  if (!next.length) throw new Error('No frames could be extracted.');
  stop(); frames = next; current = 0; description = text;
  $('print').disabled = false;
  $('strip').replaceChildren(...frames.map((src, i) => {
    const button = document.createElement('button'), img = document.createElement('img'), label = document.createElement('span');
    button.type = 'button'; button.setAttribute('aria-label', `Show page ${i + 1}`);
    img.src = src; img.alt = ''; label.textContent = String(i + 1).padStart(2, '0');
    button.append(img, label); button.addEventListener('click', () => { stop(); show(i); });
    return button;
  }));
  $('status').textContent = message;
  show(0); buildPrint();
}
function sample() {
  generation++;
  const next = [], count = Number($('count').value);
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.strokeStyle = '#111'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(20, 180); ctx.lineTo(340, 180); ctx.stroke();
    const x = 45 + i / (count - 1) * 270, y = 150 - Math.sin(i / (count - 1) * Math.PI) * 100;
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(x, y, 22, 0, Math.PI * 2); ctx.fill();
    next.push(canvas.toDataURL('image/png'));
  }
  display(next, 'Sample ready: a ball takes one paper leap.', 'Sample animation: a ball leaps across the page.');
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
async function videoFrames(file, count) {
  const video = document.createElement('video'), url = URL.createObjectURL(file);
  try {
    video.muted = true; video.preload = 'auto'; video.playsInline = true;
    const loaded = waitEvent(video, 'loadeddata'); video.src = url; video.load(); await loaded;
    if (!Number.isFinite(video.duration) || video.duration <= 0 || video.duration > 60) throw new Error('Choose a video between 0 and 60 seconds long.');
    if (!video.videoWidth || !video.videoHeight) throw new Error('The video has no image frames.');
    const result = [];
    for (let i = 0; i < count; i++) {
      const time = Math.min(video.duration * i / count, Math.max(0, video.duration - .001));
      if (Math.abs(video.currentTime - time) > .0001) {
        const seeked = waitEvent(video, 'seeked'); video.currentTime = time; await seeked;
      }
      result.push(frameFrom(video, video.videoWidth, video.videoHeight));
    }
    return result;
  } finally { video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); }
}
async function gifFrames(file, count) {
  if (!('ImageDecoder' in window) || !await ImageDecoder.isTypeSupported('image/gif')) throw new Error('This browser cannot decode animated GIFs. Try a video or a browser with GIF decoding support.');
  const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: 'image/gif' });
  try {
    await decoder.tracks.ready;
    const track = decoder.tracks.selectedTrack;
    if (!track || track.frameCount < 2) throw new Error('This GIF does not contain an animated sequence.');
    const total = Math.min(count, track.frameCount), result = [];
    for (let i = 0; i < total; i++) {
      const { image } = await decoder.decode({ frameIndex: Math.floor(i * track.frameCount / total) });
      try { result.push(frameFrom(image, image.displayWidth, image.displayHeight)); } finally { image.close(); }
    }
    return result;
  } finally { decoder.close(); }
}
async function load(file) {
  const token = ++generation;
  if (!file) return;
  $('print').disabled = true;
  $('status').textContent = 'Extracting frames locally…';
  try {
    if (!file.size || file.size > MAX_BYTES) throw new Error('Choose a non-empty file no larger than 50 MB.');
    const gif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
    if (!gif && !file.type.startsWith('video/')) throw new Error('Choose a video or an animated GIF.');
    const next = gif ? await gifFrames(file, Number($('count').value)) : await videoFrames(file, Number($('count').value));
    if (token !== generation) return;
    display(next, `${next.length} frames ready. Images are cropped to fit the page.`, `Frame from ${file.name}, cropped to fit.`);
  } catch (error) {
    if (token === generation) {
      $('status').textContent = `Could not make a flipbook: ${error.message} The previous booklet is still available.`;
      $('print').disabled = false;
    }
  }
}

function buildPrint() {
  const letter = $('paper').value === 'Letter', pw = letter ? 215.9 : 210, ph = letter ? 279.4 : 297;
  document.documentElement.style.setProperty('--pw', `${pw}mm`);
  document.documentElement.style.setProperty('--ph', `${ph}mm`);
  $('pagesize').textContent = `@page { size: ${pw}mm ${ph}mm; margin: 0; }`;
  const total = Math.ceil(frames.length / 4) * 4, leaves = total / 4, sheets = Math.ceil(leaves / 3), pages = [];
  const left = (pw - 180) / 2;
  function panel(n, x, y) {
    const image = frames[n - 1] ? `<image href="${frames[n - 1]}" x="${x + 5}" y="${y + 1}" width="80" height="${80 * HEIGHT / WIDTH}" preserveAspectRatio="xMidYMid meet"/>` : '';
    return `${image}<text x="${x + 4}" y="${y + 53}" font-size="2.5">${n <= frames.length ? `PAGE ${n}` : 'BLANK'}</text>`;
  }
  for (let sheet = 0; sheet < sheets; sheet++) for (let side = 0; side < 2; side++) {
    let art = `<text x="${left}" y="10" font-size="3">FLIPBOOK / SHEET ${sheet + 1} OF ${sheets} / ${side ? 'BACK' : 'FRONT'} / LONG-EDGE DUPLEX</text>`;
    for (let row = 0; row < 3; row++) {
      const leaf = sheet * 3 + row;
      if (leaf >= leaves) continue;
      const y = 20 + row * 70;
      // On the back, the printer's long-edge turn mirrors the physical left and right panels.
      const a = side ? leaf * 2 + 2 : total - leaf * 2;
      const b = side ? total - leaf * 2 - 1 : leaf * 2 + 1;
      art += `<rect x="${left}" y="${y}" width="180" height="55" fill="none" stroke="#000" stroke-width=".25"/><line x1="${left + 90}" y1="${y}" x2="${left + 90}" y2="${y + 55}" stroke="#000" stroke-width=".2" stroke-dasharray="1 1"/>${panel(a, left, y)}${panel(b, left + 90, y)}<text x="${left}" y="${y + 59}" font-size="2.5">STRIP ${leaf + 1} / ${side ? 'BACK' : 'FRONT'} / FOLD AT DASHED LINE</text>`;
    }
    art += `<line x1="${left}" y1="${ph - 15}" x2="${left + 50}" y2="${ph - 15}" stroke="#000" stroke-width=".5"/><line x1="${left}" y1="${ph - 17}" x2="${left}" y2="${ph - 13}" stroke="#000" stroke-width=".3"/><line x1="${left + 50}" y1="${ph - 17}" x2="${left + 50}" y2="${ph - 13}" stroke="#000" stroke-width=".3"/><text x="${left + 53}" y="${ph - 14}" font-size="3">50 MM / PRINT AT 100%</text>`;
    pages.push(`<div class="print-page"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${pw} ${ph}">${art}</svg></div>`);
  }
  $('print-sheets').innerHTML = pages.join('');
}
$('upload').addEventListener('change', event => { load(event.target.files[0]); event.target.value = ''; });
$('sample').addEventListener('click', sample);
$('count').addEventListener('change', () => { $('status').textContent = 'Choose a clip again to resample, or use the sample.'; });
$('paper').addEventListener('change', buildPrint);
$('print').addEventListener('click', () => { stop(); buildPrint(); window.print(); });
$('play').addEventListener('click', () => {
  if (timer) { stop(); return; }
  $('play').textContent = 'Pause preview'; $('play').setAttribute('aria-pressed', 'true');
  timer = setInterval(() => show((current + 1) % frames.length), 150);
});
sample();

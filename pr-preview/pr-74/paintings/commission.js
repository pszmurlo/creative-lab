// Average the 16×16 light map into nine regions. Each pixel belongs to one region.
function commissionBrief(light, aspect) {
  const totals = Array(9).fill(0);
  const counts = Array(9).fill(0);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const row = Math.floor((y + 0.5) * 3 / 16);
      const column = Math.floor((x + 0.5) * 3 / 16);
      const region = row * 3 + column;
      totals[region] += light[y * 16 + x];
      counts[region]++;
    }
  }
  const tones = totals.map((total, region) => total / counts[region]);
  const brightest = Math.max(...tones), darkest = Math.min(...tones);
  const positions = ['upper left', 'top center', 'upper right', 'middle left', 'center',
    'middle right', 'lower left', 'bottom center', 'lower right'];
  const shape = aspect > 1.1 ? 'horizontal' : aspect < 1 / 1.1 ? 'vertical' : 'nearly square';
  const clues = [`Compose a ${shape} frame.`];
  if (brightest - darkest < 16) {
    clues.push('Keep the light even across the frame, with little contrast between regions.');
  } else {
    clues.push(`Put your brightest area at the ${positions[tones.indexOf(brightest)]}.`,
      `Look for a dark mass at the ${positions[tones.indexOf(darkest)]}.`);
  }
  return { clues, tones };
}

const $ = id => document.getElementById(id);
const paintings = window.PAINTINGS;
let target, photoURL;
let revision = 0;

function clearResult() {
  $('result').hidden = true;
  $('photo').removeAttribute('src');
  $('art').replaceChildren();
  $('caption').replaceChildren();
  $('score').textContent = '';
  if (photoURL) URL.revokeObjectURL(photoURL);
  photoURL = null;
}

function newCommission() {
  revision++;
  clearResult();
  const pool = paintings.filter(p => p !== target);
  target = pool[Math.floor(Math.random() * pool.length)];
  preparePainting(target);
  const { clues, tones } = commissionBrief(target.Lr, target.ar);
  $('clues').replaceChildren(...clues.map(text => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  }));
  $('map').style.setProperty('--aspect', target.ar);
  $('map').replaceChildren(...tones.map(tone => {
    const cell = document.createElement('span');
    cell.style.backgroundColor = `rgb(${tone} ${tone} ${tone})`;
    return cell;
  }));
  $('status').textContent = '';
}

// Keep the indexed colour study available if the museum reproduction is offline.
function colourStudy(p) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 4;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Colour study of ' + p.t);
  const ctx = canvas.getContext('2d'), rgb = b64(p.C);
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = `rgb(${rgb[i * 3]} ${rgb[i * 3 + 1]} ${rgb[i * 3 + 2]})`;
    ctx.fillRect(i % 4, Math.floor(i / 4), 1, 1);
  }
  canvas.style.aspectRatio = p.ar;
  return canvas;
}

async function submitPhoto(file) {
  const ticket = ++revision;
  if (!file?.type.startsWith('image/')) {
    $('status').textContent = 'Choose an image file, such as a JPG or PNG.';
    return;
  }
  $('status').textContent = 'Reading your photo…';
  const url = URL.createObjectURL(file);
  const photo = new Image();
  photo.src = url;
  let fp;
  try {
    await photo.decode();
    if (ticket !== revision) return;
    fp = fingerprint(photo, photo.naturalWidth, photo.naturalHeight);
  } catch {
    if (ticket === revision) $('status').textContent = 'Couldn’t open that photo. Try a JPG or PNG.';
    return;
  } finally {
    if (!fp) URL.revokeObjectURL(url);
  }

  clearResult();
  photoURL = url;
  $('photo').src = url;
  const painting = target;
  const img = paintingImg(painting, false);
  img.onerror = () => {
    if (img.parentElement !== $('art')) return;
    $('art').replaceChildren(colourStudy(painting));
    $('caption').append(' · Reproduction unavailable. Showing its colour study.');
  };
  $('art').replaceChildren(img);
  $('caption').replaceChildren(paintingCaption(painting, false));
  $('score').textContent = pct(distance(fp, painting, false)) + '%';
  $('result').hidden = false;
  $('status').textContent = '';
  $('result-title').focus();
}

$('new').onclick = () => { newCommission(); $('brief-title').focus(); };
$('file').onchange = e => {
  if (e.target.files.length) submitPhoto(e.target.files[0]);
  e.target.value = '';
};
const drop = $('drop');
drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = e => {
  e.preventDefault();
  drop.classList.remove('over');
  submitPhoto(e.dataTransfer.files[0]);
};
document.addEventListener('paste', e => {
  if (e.clipboardData.files.length) submitPhoto(e.clipboardData.files[0]);
});
newCommission();

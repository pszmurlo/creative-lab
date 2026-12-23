import {layers, size, rise, partName, project} from './model.mjs';
import {drawModel} from './render.mjs';
const get = id => document.getElementById(id);
const angle = get('angle'), layer = get('layer');
layer.max = layer.value = layers.length;

function plan(course) {
  const grid = Array.from({length:size+1}, (_,i) => `M${i} 0v16 M0 ${i}h16`).join(' ');
  const rects = course.map(({x,y,w,d}) => `<rect class="brick" x="${x}" y="${size-y-d}" width="${w}" height="${d}" fill="#dce5ad" stroke="#27332b" stroke-width=".13"/>`).join('');
  const studs = course.flatMap(({x,y,w,d}) => Array.from({length:w*d}, (_,i) =>
    `<circle cx="${x+i%w+.5}" cy="${size-y-Math.floor(i/w)-.5}" r=".17" fill="none" stroke="#526049" stroke-width=".07"/>`)).join('');
  return `<svg viewBox="-.15 -.15 16.3 16.3" role="img" aria-label="Top view of layer ${course[0].z+1}, front edge at bottom">
    <rect class="bg" width="16" height="16" fill="#f5f5eb"/><path class="grid" d="${grid}" stroke="#9da793" stroke-width=".045"/>${rects}${studs}</svg>`;
}

function updateLight() {
  const degrees = +angle.value, count = +layer.value;
  const path = project(layers.slice(0,count), degrees).flatMap((spans,z) =>
    spans.map(([a,b]) => `M${a} ${rise*(layers.length/2-z)}h${b-a}v${-rise}H${a}Z`)).join(' ');
  get('silhouette').setAttribute('d',path);
  const cat = degrees%180===0, teapot = degrees%180===90;
  const name = cat ? 'Cat' : teapot ? 'Teapot' : 'Between shadows';
  get('shadow-name').textContent = count===layers.length ? name : 'Partial build';
  get('projection').setAttribute('aria-label', `${name} projection at ${degrees} degrees, through ${count} layers`);
  get('degrees').textContent = get('screen-angle').textContent = degrees+'°';
  angle.setAttribute('aria-valuetext',degrees+' degrees');
  for (const button of document.querySelectorAll('[data-angle]'))
    button.setAttribute('aria-pressed', +button.dataset.angle===degrees%360);
  drawModel(get('sculpture'),layers.slice(0,count),degrees);
}

function updateLayer() {
  const count = +layer.value, course = layers[count-1];
  get('layer-label').textContent = `Layer ${count} / ${layers.length}`;
  get('prev').disabled = count===1;
  get('next').disabled = count===layers.length;
  get('plan').innerHTML = plan(course);
  get('build-count').textContent = layers.slice(0,count).flat().length+' bricks';
  get('sculpture').setAttribute('aria-label',`Isometric sculpture built through layer ${count} of ${layers.length}`);
  updateLight();
}

angle.addEventListener('input',updateLight);
layer.addEventListener('input',updateLayer);
for (const button of document.querySelectorAll('[data-angle]')) button.addEventListener('click',() => {
  angle.value = button.dataset.angle;
  updateLight();
});
for (const [id,step] of [['prev',-1],['next',1]]) get(id).addEventListener('click',() => {
  layer.value = +layer.value + step;
  updateLayer();
});
new ResizeObserver(() => drawModel(get('sculpture'),layers.slice(0,+layer.value),+angle.value)).observe(get('sculpture'));

function lampMat() {
  // Millimetres at 100% print scale. Plate extends from (14,12) to (142,140).
  const grid = Array.from({length:17}, (_,i) => `M${14+8*i} 12v128 M14 ${12+8*i}h128`).join(' ');
  return `<svg class="mat" viewBox="0 0 170 170" role="img" aria-label="Full-size baseplate outline and perpendicular lamp axes">
    <rect x="14" y="12" width="128" height="128" fill="none" stroke="#202520" stroke-width=".6"/>
    <path d="${grid}" fill="none" stroke="#999" stroke-width=".15"/>
    <g fill="#222" font-family="Space Mono, monospace" font-size="3.2" text-anchor="middle">
      <text x="78" y="9">BACK · CAT SCREEN</text><text x="78" y="78">16 × 16 BASEPLATE</text>
      <text x="78" y="166">0° CAT LAMP</text><text transform="translate(167 76) rotate(-90)">90° TEAPOT LAMP</text>
      <text transform="translate(10 76) rotate(-90)">TEAPOT SCREEN</text></g>
    <path d="M78 160v-17m-2 3 2-3 2 3 M160 76h-15m3-2-3 2 3 2" fill="none" stroke="#222" stroke-width=".65"/>
  </svg>`;
}
function buildPack() {
  const inventory = new Map();
  for (const brick of layers.flat()) inventory.set(partName(brick),(inventory.get(partName(brick)) || 0)+1);
  const parts = [...inventory].sort().map(([k,n]) => `${n} of ${k}`).join(' · ');
  let sheets = '';
  for (let from=0;from<layers.length;from+=6) {
    const figures = layers.slice(from,from+6).map((course,i) =>
      `<figure>${plan(course)}<figcaption>Layer ${from+i+1} · ${course.length} bricks</figcaption></figure>`).join('');
    sheets += `<section class="sheet"><h1>Double Shadow / Build guide</h1><h2>Layers ${from+1}–${from+6}</h2>
      <p>Use one 16×16 baseplate and ${layers.flat().length} opaque, standard-height bricks. Inventory for the full build (stud dimensions): ${parts}.</p>
      <p>Start at layer 1. Keep the front edge nearest you. Each grid square is one stud and each heavy outline is one brick. Add only the pictured bricks at each step.</p>
      <div class="plans">${figures}</div></section>`;
  }
  get('print-pack').innerHTML = sheets + `<section class="sheet"><h1>Double Shadow / Lamp mat</h1>
    <p>Print at 100% (actual size). Check that the square measures 128 mm on each side. Align the baseplate with the square and the build guide’s front edge with the cat arrow.</p>
    ${lampMat()}<p>Place a small light along either arrow, level with the middle of the sculpture. Put an upright white screen close behind the opposite edge. Move the light farther away for a closer match to the parallel-ray preview.</p></section>`;
}
get('print').addEventListener('click',() => window.print());
buildPack();
updateLayer();

import { draw, PAGE, PENS, SAMPLES } from './drawing.mjs';
import { clean } from './shape.mjs';
import { PAPERS } from './net.mjs';
import { lines, painter, ruleCanvas, sheetSvg } from './sheets.mjs';
import { Scene } from './scene.mjs';

const $ = id => document.getElementById(id), KEY = 'paper-creature', calm = matchMedia('(prefers-reduced-motion: reduce)');
const SMALL = 420, SHARP = 2000, MATTE = 5, PRINT = 8; // pixels: the outline's picture, the colours, and per mm on the mat and on paper
const board = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; };

/* ---------- State: kept in this browser ---------- */
const DEFAULT = { from: 'cat', marks: [], size: 18, puff: 80, detail: 'medium', paper: 'a4' };
const num = v => Number.isFinite(v), hex = v => /^#[0-9a-f]{6}$/i.test(v), okMark = m => m && hex(m.c) && (num(m.x) && num(m.y) || (num(m.w) && m.w >= 0 && m.w < 200 || m.a !== undefined && num(m.a)) && (typeof m.d === 'string' && /^[MLCQSTAHVZmlcqstahvz\d\s.,-]+$/.test(m.d) || Array.isArray(m.p) && m.p.length > 0 && m.p.every(p => Array.isArray(p) && p.length === 2 && p.every(num))));
function restore() {
  let s; try { s = JSON.parse(localStorage.getItem(KEY)); } catch { } if (!s || typeof s !== 'object') return { ...DEFAULT };
  const ok = { marks: v => Array.isArray(v) && v.length < 2000 && v.every(okMark), size: v => num(v) && v >= 10 && v <= 30, puff: v => num(v) && v >= 20 && v <= 120, detail: v => ['easy', 'medium', 'fine'].includes(v), paper: v => v in PAPERS };
  const out = { ...DEFAULT }; for (const k in ok) if (ok[k](s[k])) out[k] = s[k]; if (s.from in SAMPLES || s.from === 'own' && out.marks.length) out.from = s.from; return out;
}
const state = restore(); let saving = 0;
const save = () => { clearTimeout(saving); saving = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify({ ...state, from: state.from === 'photo' ? (state.marks.length ? 'own' : 'cat') : state.from })); } catch { } }, 300); };
const say = (text, kind = '') => { if ($('status').textContent !== text) $('status').textContent = text; $('status').className = `status ${kind}`; };

/* ---------- The picture: a drawing made here, or a photo ---------- */
let art = null, small = null, fresh = false; // art: the colours, sharp; small: what the outline is traced from
const pixels = c => { const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height); return { data: d.data, width: c.width, height: c.height }; };
function fromMarks(marks) {
  art = board(SHARP, SHARP * PAGE.h / PAGE.w); draw(art.getContext('2d', { willReadFrequently: true }), marks, SHARP / PAGE.w);
  small = board(SMALL, SMALL * PAGE.h / PAGE.w); const g = small.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(art, 0, 0, small.width, small.height); fresh = true;
}
async function fromPhoto(file) {
  let img; try { img = await createImageBitmap(file); } catch { say('This browser can’t open that file. Try a JPEG or PNG.', 'err'); return false; }
  const cut = (x, y, w, h, longest) => { const k = Math.min(1, longest / Math.max(w, h)), c = board(Math.max(1, w * k), Math.max(1, h * k)), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(img, x, y, w, h, 0, 0, c.width, c.height); return c; };
  say('Looking for the drawing…'); const first = cut(0, 0, img.width, img.height, SMALL), found = await compute({ picture: pixels(first), options: { size: 100, detail: 'easy' }, paper: 'a4' });
  if (!found || found.empty) { img.close(); say('No drawing found in that photo. Fill the frame with the page, in even light.', 'err'); return false; }
  // Frame the drawing with a little paper round it, so none of the detail goes to waste
  const k = img.width / first.width, [a, b, c, d] = found.box, m = Math.max(c - a, d - b) * 0.1, x = Math.max(0, a - m) * k, y = Math.max(0, b - m) * k, w = Math.min(img.width, (c + m) * k) - x, h = Math.min(img.height, (d + m) * k) - y;
  art = cut(x, y, w, h, 1600); small = cut(x, y, w, h, SMALL); img.close();
  const g = art.getContext('2d'), p = pixels(art), { rgb, cut: mask } = clean(p); if (!mask) { for (let i = 0; i < rgb.length / 3; i++) for (let c = 0; c < 3; c++) p.data[i * 4 + c] = rgb[i * 3 + c] * 255; g.putImageData(new ImageData(p.data, art.width, art.height), 0, 0); }
  else { g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, art.width, art.height); }
  fresh = true; return true;
}

/* ---------- Working it out, off the page's own thread ---------- */
let worker = null, jobs = new Map(), ids = 0, inline = null;
const compute = job => new Promise(done => {
  const id = ++ids; const here = async () => { inline ||= await import('./worker.mjs'); done(inline.work(job)); };
  if (worker === false) { here(); return; }
  if (!worker) { try { worker = new Worker('worker.mjs', { type: 'module' }); worker.onmessage = e => { jobs.get(e.data.id)?.done(e.data); jobs.delete(e.data.id); }; worker.onerror = () => { const left = [...jobs.values()]; jobs.clear(); worker = false; for (const j of left) j.here(); }; } catch { worker = false; here(); return; } }
  jobs.set(id, { done, here }); worker.postMessage({ id, ...job });
});

let model = null, turn = 0, urls = [], pagesReady = Promise.resolve();
let soon = 0; const change = (wait = 0, then) => { save(); clearTimeout(soon); soon = setTimeout(() => make(then), wait); };
async function make(then) {
  const me = ++turn, picture = fresh ? pixels(small) : null; fresh = false; $('print').disabled = true;
  const r = await compute({ picture, options: { size: state.size * 10, detail: state.detail, puff: state.puff / 100 }, paper: state.paper }); if (r.broke) console.error(r.broke);
  if (me !== turn) { if (picture) fresh ||= false; return; }
  if (r.empty) { say('Nothing to fold yet. Draw one closed shape, or colour it in.', 'warn'); model = null; $('sheets').replaceChildren(); facts(); if (!editing) openPad(state.from === 'own' ? state.marks : []); return; }
  const { body, plan, page } = r, ratio = art.width / small.width, P = PAPERS[plan.paper], paint = painter(body, art, ratio), ruled = Array.from({ length: plan.sheets }, (_, s) => lines(plan, body, s));
  model = { body, plan, paint }; const sheet = (s, coloured) => { const c = board(P.w * MATTE, P.h * MATTE), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); if (coloured) paint(g, plan, s, MATTE); ruleCanvas(g, coloured ? ruled[s] : { ...ruled[s], away: '', toward: '' }, MATTE); return c; };
  if (scene) { fit(); scene.set(body, plan, { canvas: art, page }, [true, false].flatMap(on => ruled.map((_, s) => sheet(s, on)))); } else flat();
  const notes = []; if (r.clipped) notes.push('The drawing runs off the edge of the picture.'); if (r.parts > 1) notes.push(`${r.parts} separate shapes: only the biggest was folded. Join them with a line or a fill.`); if (r.thin > 0.012) notes.push('Lines too thin to fold, like whiskers, were left off.'); if (plan.pieces.some(p => p.tooBig)) notes.push('One part is bigger than the sheet. Make the animal smaller.');
  say(notes.join(' '), notes.length ? 'warn' : ''); facts(); describe(); preview(me); then ? then() : wake();
}
async function preview(me) { // the sheets as they print: colours as a picture, lines as lines
  const { body, plan, paint } = model, P = PAPERS[plan.paper], out = [], name = state.from in SAMPLES ? `Paper Creature: ${SAMPLES[state.from].name}` : 'Paper Creature';
  for (let s = 0; s < plan.sheets; s++) {
    const c = board(P.w * PRINT, P.h * PRINT), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); paint(g, plan, s, PRINT); const blob = await new Promise(f => c.toBlob(f, 'image/jpeg', 0.93)); c.width = 0; if (me !== turn) { out.forEach(o => URL.revokeObjectURL(o.url)); return; }
    const url = URL.createObjectURL(blob); out.push({ url, svg: sheetSvg(plan, body, s, url, { name }) }); await new Promise(f => setTimeout(f));
  }
  if (me !== turn) { out.forEach(o => URL.revokeObjectURL(o.url)); return; }
  $('sheets').innerHTML = out.map((o, s) => `<div class="frame" role="img" aria-label="Sheet ${s + 1} of ${out.length}: ${contents(plan, s)}">${o.svg}</div>`).join(''); $('sheets').style.setProperty('--w', `${P.w}mm`); $('sheets').style.setProperty('--h', `${P.h - 0.5}mm`);
  $('pageSize').textContent = `@media print { @page { size: ${plan.paper === 'letter' ? 'letter' : 'A4'}; margin: 0; } }`; urls.forEach(u => URL.revokeObjectURL(u)); urls = out.map(o => o.url);
  await Promise.all(urls.map(u => { const i = new Image(); i.src = u; return i.decode().catch(() => { }); })); if (me === turn) $('print').disabled = false;
}
const contents = (plan, s) => { const n = { left: 0, right: 0, band: 0 }; for (const p of plan.pieces) if (p.sheet === s) n[p.part]++; return Object.entries({ left: 'left side', right: 'right side', band: 'band' }).filter(([k]) => n[k]).map(([k, w]) => `${n[k]} ${n[k] > 1 ? 'parts' : 'part'} of the ${w}`).join(', '); };
const cm = mm => (mm / 10).toFixed(mm < 100 ? 1 : 0);
function facts() {
  const list = []; if (model) { const { body, plan } = model; list.push([`${cm(body.width)} × ${cm(body.height)} × ${cm(body.depth)}`, 'cm long, high, deep'], [plan.sheets, plan.sheets > 1 ? 'sheets' : 'sheet'], [plan.pieces.length, 'parts to cut'], [plan.folds, 'folds'], [plan.seams, 'glued edges']); }
  $('facts').replaceChildren(...list.map(([v, k]) => { const d = document.createElement('div'); d.innerHTML = '<dt></dt><dd></dd>'; d.firstChild.textContent = k; d.lastChild.textContent = v; return d; }));
  $('print').textContent = model ? `Print ${model.plan.sheets > 1 ? `the ${model.plan.sheets} sheets` : 'the sheet'}` : 'Print the sheets';
  if (!model) return; const { stand } = model.body, n = model.plan.bare;
  $('bare').textContent = n ? `${n > 1 ? `${n} slits are` : 'One slit is'} too narrow for a tab: close ${n > 1 ? 'them' : 'it'} from the inside with tape, where the letters are red.` : '';
  $('feet').innerHTML = stand.ok ? '<b>Stand it up.</b> Its weight falls between its feet, so it should stand by itself.' : '<b>Hang it up.</b> Its weight doesn’t fall between its feet, so it would tip over. Pull a thread through the small circle on the band and it hangs level.';
}

/* ---------- The mat ---------- */
const view = $('view'); let scene = null, moment = 1, running = 0, moving = 0, burst = 8, last = 0, shown = true;
try { scene = new Scene(view); } catch (e) { console.info(e.message); }
view.addEventListener('webglcontextlost', e => { e.preventDefault(); cancelAnimationFrame(running); running = 0; });
view.addEventListener('webglcontextrestored', () => { scene = new Scene(view); scene.moment = moment; make(); });
const flat = () => { view.width = art.width; view.height = art.height; view.style.objectFit = 'contain'; view.getContext('2d').drawImage(art, 0, 0); $('when').hidden = true; };
function fit() { const b = view.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2), k = Math.min(d, Math.sqrt(2.2e6 / Math.max(1, b.width * b.height))), w = Math.round(b.width * k), h = Math.round(b.height * k); if (w && h && (view.width !== w || view.height !== h)) { view.width = w; view.height = h; return true; } return false; }
const wake = () => { if (scene) scene.count = 0; if (!running && scene) running = requestAnimationFrame(frame); };
function frame(now) { // while something moves: a few directions of light, redone every frame. At rest: more and more of them
  running = 0; if (!scene.model || editing || !shown) return; const busy = moving > 0 || drag, gap = now - last; last = now;
  if (busy && gap < 200) burst = Math.max(4, Math.min(14, burst + (gap > 30 ? -1 : gap < 20 ? 1 : 0)));
  const held = scene.count; if (held < 256 || busy) scene.draw(busy ? burst : 8, busy || !held); if (busy || scene.count < 256) running = requestAnimationFrame(frame);
}
new ResizeObserver(() => { if (scene && fit()) wake(); }).observe(view);
new IntersectionObserver(([e]) => { shown = e.isIntersecting; if (shown && scene?.count < 256) { const c = scene.count; wake(); scene.count = c; } }, { rootMargin: '100px' }).observe(view);

const WORDS = ['The drawing', 'The creature', 'The sheets'];
function setMoment(v) { moment = v; if (scene) scene.moment = v; $('moment').value = Math.round(v * 100); const near = Math.round(v), at = Math.abs(v - near) < 0.03; $('moment').setAttribute('aria-valuetext', at ? WORDS[near] : v < 1 ? `Standing up, ${Math.round(v * 100)}%` : `Unfolding, ${Math.round((v - 1) * 100)}%`); for (const b of $('stops').children) b.setAttribute('aria-pressed', at && +b.dataset.v === near); }
let anim = 0;
function go(to, from = moment) { // travel to a moment
  cancelAnimationFrame(anim); moving = 0; if (calm.matches || !scene) { setMoment(to); describe(); wake(); return; }
  const span = Math.abs(to - from), time = 900 + 1900 * span; let t0 = 0; moving = 1; const step = now => { t0 ||= now; const s = Math.min(1, (now - t0) / time), e = s < 0.5 ? 2 * s * s : 1 - (2 - 2 * s) ** 2 / 2; setMoment(from + (to - from) * e); if (s < 1) anim = requestAnimationFrame(step); else { moving = 0; describe(); } wake(); }; setMoment(from); anim = requestAnimationFrame(step); wake();
}
const halt = () => { cancelAnimationFrame(anim); moving = 0; };
$('moment').addEventListener('input', e => { halt(); let v = e.target.value / 100; if (Math.abs(v - 1) < 0.025) v = 1; setMoment(v); wake(); });
$('moment').addEventListener('change', () => describe());
for (const b of $('stops').children) b.onclick = () => go(+b.dataset.v);
let drag = null;
view.addEventListener('pointerdown', e => { if (scene && e.button === 0) { drag = [e.clientX, e.clientY, scene.yaw, scene.pitch]; view.setPointerCapture(e.pointerId); } });
view.addEventListener('pointermove', e => { if (drag) look(drag[2] - (e.clientX - drag[0]) * 0.009, e.pointerType === 'mouse' ? drag[3] + (e.clientY - drag[1]) * 0.006 : drag[3]); });
for (const n of ['pointerup', 'pointercancel']) view.addEventListener(n, () => { drag = null; wake(); });
view.addEventListener('keydown', e => { const d = { ArrowLeft: [0.15, 0], ArrowRight: [-0.15, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }[e.key]; if (d && scene) { e.preventDefault(); look(scene.yaw + d[0], scene.pitch + d[1]); } });
const look = (yaw, pitch) => { scene.yaw = yaw; scene.pitch = Math.max(-0.75, Math.min(1.1, pitch)); wake(); };
function describe() {
  if (!model) return; const { body, plan } = model, what = state.from in SAMPLES ? `The ${SAMPLES[state.from].name.toLowerCase()}` : 'Your animal', near = Math.round(moment);
  view.setAttribute('aria-label', near === 0 ? `${what} as a flat drawing on a cutting mat.` : near === 1 ? `${what} in folded paper, ${cm(body.width)} cm long and ${cm(body.height)} cm high, ${body.stand.ok ? 'standing on' : 'hanging on a thread over'} its own drawing.` : `${what} taken apart: ${plan.pieces.length} flat parts on ${plan.sheets} sheets.`);
}

/* ---------- The drawing page ---------- */
const pad = $('pad'), ink = pad.getContext('2d', { willReadFrequently: true }), under = board(PAGE.w, PAGE.h), base = under.getContext('2d', { willReadFrequently: true });
let editing = false, marks = [], past = [], stroke = null, pen = PENS[0][0], tip = '14';
$('pens').insertAdjacentHTML('beforeend', [...PENS, ['#ffffff', 'Rubber']].map(([c, n], k) => `<label style="--c:${c}" title="${n}"${n === 'Rubber' ? ' class="rub"' : ''}><input type="radio" name="pen" value="${c}" aria-label="${n}"${k ? '' : ' checked'}></label>`).join(''));
$('pens').addEventListener('change', e => { pen = e.target.value; });
const press = (group, v) => { for (const b of group.children) b.setAttribute('aria-pressed', b.dataset.v === v); };
$('tip').onclick = e => { const b = e.target.closest('button'); if (b) { tip = b.dataset.v; press($('tip'), tip); } };
const show = () => { ink.setTransform(1, 0, 0, 1, 0, 0); ink.globalAlpha = 1; ink.globalCompositeOperation = 'source-over'; ink.drawImage(under, 0, 0); if (stroke) draw(ink, [null, stroke], 1, 1); };
const redo = () => { draw(base, marks); show(); $('hint').hidden = marks.length > 0; $('undo').disabled = !past.length; $('wipe').disabled = !marks.length; };
const put = m => { past.push(marks); marks = [...marks, m]; draw(base, marks, 1, marks.length - 1); show(); $('hint').hidden = true; $('undo').disabled = $('wipe').disabled = false; };
function openPad(from) { halt(); editing = true; marks = [...from]; past = []; stroke = null; view.hidden = $('when').hidden = $('facts').hidden = true; pad.hidden = $('tools').hidden = false; $('cancel').hidden = !model; redo(); $('pens').querySelector(':checked').focus({ preventScroll: true }); pad.scrollIntoView({ block: 'nearest' }); }
function closePad() { const held = $('tools').contains(document.activeElement); editing = false; view.hidden = $('facts').hidden = false; $('when').hidden = !scene; pad.hidden = $('tools').hidden = $('hint').hidden = true; if (scene) fit(); if (held) $('blank').focus({ preventScroll: true }); }
const spot = e => { const r = pad.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / r.width * PAGE.w), Math.round((e.clientY - r.top) / r.height * PAGE.h)]; };
pad.addEventListener('pointerdown', e => { if (e.button || stroke) return; e.preventDefault(); const p = spot(e); if (tip === 'fill') { put({ c: pen, x: p[0], y: p[1] }); return; } pad.setPointerCapture(e.pointerId); stroke = { c: pen, w: +tip, p: [p] }; stroke.id = e.pointerId; show(); });
let queued = 0;
pad.addEventListener('pointermove', e => { if (!stroke || e.pointerId !== stroke.id) return; const all = e.getCoalescedEvents?.() || []; for (const q of all.length ? all : [e]) { const p = spot(q), l = stroke.p.at(-1); if (Math.hypot(p[0] - l[0], p[1] - l[1]) >= 4) stroke.p.push(p); } queued ||= requestAnimationFrame(() => { queued = 0; show(); }); });
pad.addEventListener('pointerup', e => { if (stroke?.id !== e.pointerId) return; const { c, w, p } = stroke; stroke = null; put({ c, w, p }); });
pad.addEventListener('pointercancel', () => { stroke = null; show(); });
$('undo').onclick = () => { if (past.length) { marks = past.pop(); redo(); } };
$('wipe').onclick = () => { past.push(marks); marks = []; redo(); };
$('cancel').onclick = () => { closePad(); wake(); };
$('done').onclick = () => { if (!marks.length) { say('The page is empty. Draw one animal first.', 'warn'); return; } state.marks = marks; state.from = 'own'; closePad(); start(); };
$('blank').onclick = () => openPad([]); $('edit').onclick = () => openPad(state.from in SAMPLES ? SAMPLES[state.from].marks : state.marks);

/* ---------- Controls ---------- */
$('sample').innerHTML = Object.entries(SAMPLES).map(([k, s]) => `<button type="button" data-v="${k}">${s.name}</button>`).join('');
function start(rise = true) { // a new animal: from the flat page up
  if (state.from !== 'photo') fromMarks(state.from === 'own' ? state.marks : SAMPLES[state.from].marks); press($('sample'), state.from); $('edit').hidden = state.from === 'photo'; if (scene) scene.yaw = scene.pitch = 0;
  change(0, () => rise ? go(1, 0) : wake());
}
$('sample').onclick = e => { const b = e.target.closest('button'); if (b) { if (editing) closePad(); state.from = b.dataset.v; start(); } };
async function usePhoto(file) { if (!file) return; if (await fromPhoto(file)) { if (editing) closePad(); state.from = 'photo'; start(); } }
$('photo').onchange = e => { usePhoto(e.target.files[0]); e.target.value = ''; };
const stage = $('stage'), hasFile = e => [...e.dataTransfer?.types || []].includes('Files');
stage.addEventListener('dragover', e => { if (hasFile(e)) { e.preventDefault(); stage.classList.add('over'); } }); stage.addEventListener('dragleave', () => stage.classList.remove('over'));
stage.addEventListener('drop', e => { stage.classList.remove('over'); if (hasFile(e)) { e.preventDefault(); usePhoto(e.dataTransfer.files[0]); } });
function fields() { $('size').value = state.size; $('sizeVal').textContent = `${state.size} cm`; $('puff').value = state.puff; $('puffVal').textContent = state.puff < 45 ? 'flat' : state.puff < 95 ? 'round' : 'very round'; $('size').setAttribute('aria-valuetext', `${state.size} cm`); $('puff').setAttribute('aria-valuetext', $('puffVal').textContent); press($('detail'), state.detail); press($('paper'), state.paper); }
for (const k of ['size', 'puff']) $(k).oninput = e => { state[k] = +e.target.value; fields(); change(120); };
for (const k of ['detail', 'paper']) $(k).onclick = e => { const b = e.target.closest('button'); if (b) { state[k] = b.dataset.v; fields(); change(); } };
$('print').onclick = () => window.print();

fields(); if (calm.matches) setMoment(1); else setMoment(0); start();

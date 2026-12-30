// Felt-tip drawings as a list of marks, on a page 1000 wide and 800 high. The visitor's own strokes and the sample creatures are the same kind of list.
//   { c, w, p: [[x, y], …] } a stroke by hand    { c, w, d } a pen line along an SVG path    { c, d, a } a patch coloured in with strokes at angle a    { c, x, y } a poured fill
export const PAGE = { w: 1000, h: 800 };
export const PENS = [['#1b1a19', 'Black'], ['#d8301f', 'Red'], ['#f08a1c', 'Orange'], ['#f6c927', 'Yellow'], ['#3f9a4a', 'Green'], ['#2f78c4', 'Blue'], ['#8a56a8', 'Purple'], ['#8d5a35', 'Brown'], ['#f09bb0', 'Pink']];

const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
// A small repeatable random number, so a drawing looks the same every time it is drawn
const dice = seed => () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; };

export function draw(g, marks, k = 1, from = 0) { // from: skip the marks already on the canvas
  if (!from) { g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, g.canvas.width, g.canvas.height); }
  for (let n = from; n < marks.length; n++) {
    const m = marks[n]; g.save(); g.setTransform(k, 0, 0, k, 0, 0); g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = m.c;
    if (m.x !== undefined) { g.restore(); pour(g, m, k); continue; }
    const dark = m.c === PENS[0][0] || m.c === '#ffffff'; g.globalCompositeOperation = dark ? 'source-over' : 'multiply';
    if (m.a !== undefined) { // coloured in: an even coat, then the streaks where strokes overlap
      const path = new Path2D(m.d), r = dice(n * 77 + 11), s = Math.sin(m.a), c = Math.cos(m.a), W = m.w || 24; g.clip(path); g.globalAlpha = 0.86; g.fill(path); g.globalAlpha = 0.2; g.lineWidth = W;
      g.beginPath(); for (let u = -900; u < 900; u += W * (0.72 + 0.1 * r())) { const j = () => (r() - 0.5) * W * 0.5, a = u + j(), b = u + j(); g.moveTo(500 + c * -900 - s * a, 400 + s * -900 + c * a); g.quadraticCurveTo(500 - s * (u + j() * 3), 400 + c * (u + j() * 3), 500 + c * 900 - s * b, 400 + s * 900 + c * b); g.stroke(); g.beginPath(); }
    } else if (m.d) { g.lineWidth = m.w; const path = new Path2D(m.d); if (m.w) g.stroke(path); else g.fill(path); }
    else { // by hand: smooth through the midpoints
      const p = m.p; g.lineWidth = m.w; g.beginPath(); g.moveTo(...p[0]); if (p.length < 3) g.lineTo(...(p[1] || [p[0][0] + 0.1, p[0][1]])); else { for (let i = 1; i < p.length - 1; i++) g.quadraticCurveTo(...p[i], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2); g.lineTo(...p.at(-1)); } g.stroke();
    }
    g.restore();
  }
}

function pour(g, { c, x, y }, k) { // fill the white area around a point, and a little under the lines around it
  const { width: w, height: h } = g.canvas, img = g.getImageData(0, 0, w, h), d = img.data, X = Math.round(x * k), Y = Math.round(y * k); if (X < 0 || Y < 0 || X >= w || Y >= h) return;
  const s = (Y * w + X) * 4, base = [d[s], d[s + 1], d[s + 2]], like = i => Math.abs(d[i * 4] - base[0]) + Math.abs(d[i * 4 + 1] - base[1]) + Math.abs(d[i * 4 + 2] - base[2]) < 120, seen = new Uint8Array(w * h), stack = [Y * w + X]; seen[stack[0]] = 1;
  while (stack.length) { const i = stack.pop(), px = i % w; for (const j of [px ? i - 1 : -1, px < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !seen[j] && like(j)) { seen[j] = 1; stack.push(j); } }
  const rim = seen.slice(), r = Math.max(1, Math.round(2 * k)); for (let i = 0; i < seen.length; i++) if (seen[i]) for (const o of [-r, r, -r * w, r * w]) if (i + o >= 0 && i + o < rim.length) rim[i + o] = 1;
  const [R, G, B] = rgb(c); for (let i = 0; i < rim.length; i++) if (rim[i]) { const q = i * 4; if (seen[i]) { d[q] = R; d[q + 1] = G; d[q + 2] = B; } else { d[q] = Math.min(d[q], R); d[q + 1] = Math.min(d[q + 1], G); d[q + 2] = Math.min(d[q + 2], B); } }
  g.putImageData(img, 0, 0);
}

/* ---------- Three to start from ---------- */
const INK = PENS[0][0], RED = PENS[1][0], ORANGE = PENS[2][0], YELLOW = PENS[3][0], GREEN = PENS[4][0], BLUE = PENS[5][0], PURPLE = PENS[6][0], PINK = PENS[8][0];
const CAT = 'M150 330C128 250 130 180 150 105L240 168C275 157 310 157 345 168L432 105C452 180 455 245 436 312C520 288 640 288 732 318C790 330 806 280 800 205C796 130 850 82 902 104C952 128 944 186 902 192C880 196 887 235 887 280C887 360 872 420 853 470C862 560 862 640 858 722L738 722C738 690 732 650 712 614C650 628 560 628 502 612C488 650 484 690 484 722L362 722C360 640 348 565 325 503C235 508 165 430 150 330Z';
const DINO = 'M92 250C84 190 130 140 200 132C262 124 306 150 322 196L372 150L398 236L462 196L478 290L548 262L556 352L626 340L628 420C720 470 800 500 936 470C905 560 800 610 690 604C688 640 690 690 692 730L584 730C580 690 570 660 552 632C520 644 470 646 436 638C430 670 428 700 430 730L318 730C318 660 300 590 282 540C262 480 262 430 262 372C220 372 160 366 128 340C104 320 96 290 92 250Z';
const DINO_BODY = 'M92 250C84 190 130 140 200 132C262 124 306 150 322 196C330 260 480 300 628 420C720 470 800 500 936 470C905 560 800 610 690 604C688 640 690 690 692 730L584 730C580 690 570 660 552 632C520 644 470 646 436 638C430 670 428 700 430 730L318 730C318 660 300 590 282 540C262 480 262 430 262 372C220 372 160 366 128 340C104 320 96 290 92 250Z';
const WHALE = 'M70 420C70 280 190 190 350 190C510 190 600 280 690 370C730 408 770 400 792 350C770 320 748 270 752 216C800 214 838 236 858 276C884 240 922 224 966 232C964 300 930 350 884 372C876 480 800 590 660 632C600 650 540 656 480 654L430 730C396 712 372 680 366 644C190 620 70 540 70 420Z';
export const SAMPLES = {
  cat: { name: 'Cat', marks: [
    { c: ORANGE, d: CAT, a: 0.5 }, { c: ORANGE, d: 'M548 300L566 420L600 298ZM632 302L650 440L686 306ZM808 250L880 268L884 230L804 214ZM800 330L878 352L884 312ZM270 160L292 232L316 160Z', a: 1.4, w: 14 }, { c: YELLOW, d: 'M362 722L364 668L486 668L484 722ZM738 722L738 668L860 668L858 722Z', a: 0.1, w: 16 },
    { c: PINK, d: 'M172 160L222 190L176 232ZM410 160L362 190L410 232Z', a: 0.9, w: 10 }, { c: '#ffffff', w: 0, d: 'M196 300a34 40 0 1 0 68 0a34 40 0 1 0 -68 0M322 300a34 40 0 1 0 68 0a34 40 0 1 0 -68 0' },
    { c: INK, w: 9, d: 'M196 300a34 40 0 1 0 68 0a34 40 0 1 0 -68 0M322 300a34 40 0 1 0 68 0a34 40 0 1 0 -68 0' }, { c: INK, w: 0, d: 'M222 306a14 20 0 1 0 28 0a14 20 0 1 0 -28 0M336 306a14 20 0 1 0 28 0a14 20 0 1 0 -28 0M276 362L310 362L293 382Z' },
    { c: INK, w: 9, d: 'M293 382C290 412 258 416 246 396M293 382C296 412 328 416 340 396' }, { c: INK, w: 13, d: CAT }] },
  dino: { name: 'Dinosaur', marks: [
    { c: GREEN, d: DINO_BODY, a: -0.6 }, { c: YELLOW, d: 'M282 540C262 480 262 430 262 372C330 420 380 520 436 638C420 670 428 700 430 730L318 730C318 660 300 590 282 540Z', a: 0.2, w: 18 }, { c: RED, d: 'M322 196L372 150L398 236L462 196L478 290L548 262L556 352L626 340L628 420C480 300 330 260 322 196Z', a: 1.1, w: 14 },
    { c: BLUE, w: 26, d: 'M452 420l.1 0M540 470l.1 0M600 540l.1 0M480 520l.1 0M390 360l.1 0M690 520l.1 0M770 540l.1 0' }, { c: '#ffffff', w: 0, d: 'M168 206a30 32 0 1 0 60 0a30 32 0 1 0 -60 0' }, { c: INK, w: 9, d: 'M168 206a30 32 0 1 0 60 0a30 32 0 1 0 -60 0' }, { c: INK, w: 0, d: 'M180 210a12 14 0 1 0 24 0a12 14 0 1 0 -24 0' },
    { c: INK, w: 9, d: 'M98 292C140 316 190 316 236 292M116 236l.1 0M136 230l.1 0M322 196C330 260 480 300 628 420' }, { c: INK, w: 13, d: DINO }] },
  whale: { name: 'Whale', marks: [
    { c: BLUE, d: WHALE, a: 0.35 }, { c: '#ffffff', w: 0, d: 'M84 480C200 540 420 560 640 520C620 590 560 640 480 646C250 650 110 570 84 480Z' }, { c: PINK, d: 'M84 480C200 540 420 560 640 520C620 590 560 640 480 646C250 650 110 570 84 480Z', a: 1.5, w: 16 }, { c: INK, w: 7, d: 'M170 514L182 586M250 534L262 616M340 544L348 636M430 546L436 646M520 538L528 640' },
    { c: INK, w: 9, d: 'M84 480C200 540 420 560 640 520' }, { c: '#ffffff', w: 0, d: 'M212 392a32 34 0 1 0 64 0a32 34 0 1 0 -64 0' }, { c: INK, w: 9, d: 'M212 392a32 34 0 1 0 64 0a32 34 0 1 0 -64 0' }, { c: INK, w: 0, d: 'M226 398a14 16 0 1 0 28 0a14 16 0 1 0 -28 0' }, { c: PURPLE, w: 22, d: 'M420 270l.1 0M500 300l.1 0M450 350l.1 0M570 370l.1 0M360 250l.1 0' }, { c: INK, w: 13, d: WHALE }] },
};

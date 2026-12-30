// The two printed sheets, in millimetres. Both are drawn as seen from outside, because their printed sides face the glass:
// a point x to the right in the room is x to the left on the paper.
import { EDGE, GAP, PAPERS, RIM } from './letter.mjs';

const f = v => +v.toFixed(2), TAB = 9;
// Every dot in one path: two half circles each
export const dots = (points, d, cx, cy) => points.map(([x, y]) => `M${f(cx - x - d / 2)} ${f(cy - y)}a${f(d / 2)} ${f(d / 2)} 0 1 0 ${f(d)} 0a${f(d / 2)} ${f(d / 2)} 0 1 0 ${f(-d)} 0`).join('');
// Safari spills a box as tall as the page onto a second one, so the drawing stops half a millimetre short
const page = (paper, title, body) => { const { w, h } = PAPERS[paper]; return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h - 0.5}" width="${w}mm" height="${h - 0.5}mm" font-family="'Space Mono', monospace" font-size="2.6" fill="#111"><title>${title}</title>${body}</svg>`; };
const text = (x, y, lines, more = '') => `<text ${more}>${lines.map((l, k) => `<tspan x="${f(x)}" y="${f(y + k * 3.7)}">${l}</tspan>`).join('')}</text>`;
const ruler = (x, y, mm) => `<path d="M${x} ${y - 1.5}v3M${x} ${y}h${mm}M${x + mm} ${y - 1.5}v3" stroke="#111" stroke-width=".25" fill="none"/>`;

export const middle = paper => ({ cx: PAPERS[paper].w / 2, cy: (PAPERS[paper].h - 0.5) / 2 });
export const frontMiddle = (paper, H) => ({ cx: PAPERS[paper].w / 2, cy: EDGE + 2 + RIM + H / 2 });

// Sheet 1: the back of the letter with its walls and rim, folded up into a shallow box
export function boxSheet(L) {
  const { cx, cy } = middle(L.paper), x0 = cx - L.W / 2, x1 = cx + L.W / 2, y0 = cy - L.H / 2, y1 = cy + L.H / 2, G = GAP, R = GAP + RIM;
  const side = (x, s) => `L${f(x)} ${f(y0)}L${f(x - s * 1.5)} ${f(y0 - TAB)}L${f(x - s * (G - 2))} ${f(y0 - TAB)}L${f(x - s * G)} ${f(y0)}L${f(x - s * R)} ${f(y0)}L${f(x - s * R)} ${f(y1)}L${f(x - s * G)} ${f(y1)}L${f(x - s * (G - 2))} ${f(y1 + TAB)}L${f(x - s * 1.5)} ${f(y1 + TAB)}L${f(x)} ${f(y1)}`;
  const flip = d => { const p = d.split('L').filter(Boolean).reverse(); return 'L' + p.join('L'); };
  const outline = `M${f(x0)} ${f(y0 - R)}L${f(x1)} ${f(y0 - R)}${side(x1, -1)}L${f(x1)} ${f(y1 + R)}L${f(x0)} ${f(y1 + R)}${flip(side(x0, 1))}Z`;
  const folds = `M${x0} ${y0}H${x1}V${y1}H${x0}Z`;
  const outer = `M${f(x0)} ${f(y0 - G)}H${f(x1)}M${f(x0)} ${f(y1 + G)}H${f(x1)}M${f(x0 - G)} ${f(y0)}V${f(y1)}M${f(x1 + G)} ${f(y0)}V${f(y1)}`;
  const tabs = `M${f(x0 - G)} ${f(y0)}H${f(x0)}M${f(x1)} ${f(y0)}H${f(x1 + G)}M${f(x0 - G)} ${f(y1)}H${f(x0)}M${f(x1)} ${f(y1)}H${f(x1 + G)}`;
  return page(L.paper, 'Sheet 1: the box', `<path d="M${f(x0)} ${f(y0 - G)}H${f(x1)}V${f(y0)}H${f(x1 + G)}V${f(y1)}H${f(x1)}V${f(y1 + G)}H${f(x0)}V${f(y1)}H${f(x0 - G)}V${f(y0)}H${f(x0)}Z"/>
<path class="dots" d="${dots(L.back, L.window, cx, cy)}" fill="#fff"/>
<path d="${outline}" fill="none" stroke="#111" stroke-width=".3"/>
<path d="${folds}" fill="none" stroke="#fff" stroke-width=".3" stroke-dasharray="3 2"/><path d="${outer}${tabs}" fill="none" stroke="#777" stroke-width=".3" stroke-dasharray="3 2"/>
${text(cx, y0 - G - 3.4, ['▲ UP · THIS SIDE TO THE GLASS'], 'text-anchor="middle"')}
${text(EDGE + 1, EDGE + 4, ['1  THE BOX', 'White paper,', 'printed at 100%'])}${ruler(EDGE + 1, EDGE + 17, 25)}${text(EDGE + 1, EDGE + 21.5, ['25 mm'])}
${text(x1 + 3, EDGE + 4, ['Cut the outline.', 'Fold walls up,', 'rims out flat.'])}`);
}

// Sheet 2: the front. On film it is black with clear holes; on card it is a pattern to prick
export function frontSheet(L) {
  const { w, h } = PAPERS[L.paper], { cx, cy } = frontMiddle(L.paper, L.H), film = L.kind === 'film', ow = L.W + 2 * RIM, oh = L.H + 2 * RIM, x = cx - ow / 2, y = cy - oh / 2, d = dots(L.front, L.hole, cx, cy), low = y + oh + 8;
  const art = film ? `<rect x="${f(cx - L.W / 2 - 1)}" y="${f(cy - L.H / 2 - 1)}" width="${L.W + 2}" height="${L.H + 2}"/><path class="dots" d="${d}" fill="#fff"/>` : `<path class="dots" d="${d}" fill="none" stroke="#111" stroke-width=".18"/>`;
  const steps = film ? ['Cut round the outer line. Glue the rim of the box to the', 'rim of this film, both printed sides facing the same way:', 'out, towards the glass.']
    : [`Prick every circle right through: ${L.front.length} holes, ${L.hole.toFixed(1)} mm`, 'wide. Cut round the outer line. Glue the rim of the box to', 'the back of this rim. Printed sides face the glass.'];
  return page(L.paper, 'Sheet 2: the front', `${art}<rect x="${f(x)}" y="${f(y)}" width="${ow}" height="${oh}" fill="none" stroke="#111" stroke-width=".3"/>
${text(cx, y + 6, ['▲ UP · THIS SIDE TO THE GLASS'], 'text-anchor="middle"')}
${text(x, low, [`2  THE FRONT · ${film ? 'clear film' : 'thick card'}, printed at 100%`, ...steps])}
${ruler(f(x + ow - 50), low - 1, 50)}${text(x + ow - 50, low + 4.5, ['50 mm. If it isn’t, print', 'both again at 100%.'])}`);
}

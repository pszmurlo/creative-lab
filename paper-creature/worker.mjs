// The heavy part away from the page: outline, body and net
import { build, swing, trace } from './shape.mjs';
import { unfold } from './net.mjs';
let traced = null;
export function work({ picture, options, paper }) {
  if (picture) traced = trace(picture); if (!traced) return { empty: true };
  const body = build(traced, options); if (!body) return { empty: true };
  const span = pts => { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; }, { level, back } = swing(traced.tilt, traced.mid);
  // box: the drawing in the picture; page: the picture's corners on the mat, feet at 0
  const [a, , c, d] = span(traced.loop), box = span(traced.loop.map(back)), page = [[0, traced.height], [traced.width, traced.height], [traced.width, 0], [0, 0]].map(level).map(([x, y]) => [(x - (a + c) / 2) * body.scale, (y - d) * body.scale]);
  return { body, plan: unfold(body, paper), box, page, parts: traced.parts, thin: traced.thin, clipped: traced.clipped };
}
if (typeof document === 'undefined' && typeof self !== 'undefined' && self.postMessage) self.onmessage = e => { let out; try { out = work(e.data); } catch (err) { out = { empty: true, broke: String(err) }; } self.postMessage({ id: e.data.id, ...out }); };

// The heavy arithmetic, off the page's thread. In: a picture and the glass's measures. Out: the relief, then the printable solid's own check.
import { transport, relief, solid, trace, target, match, volume, blur } from './optics.mjs';

const N = 256;
let map = null, mapKey = '';
onmessage = ({ data: { id, pixels, m, picture, dark, size, throwMm, index } }) => {
  // Changing the size or distance re-shapes the glass but moves the light the same way, so the transport is kept
  const key = `${picture}:${dark}`;
  if (key !== mapKey) { map = transport(pixels, m, N, { dark, onProgress: p => postMessage({ id, progress: p }) }); mapKey = key; }
  const t = relief(map, { size, throwMm, index }), tris = solid(t, N, size), light = trace(tris, N, { size, index, distance: throwMm, rays: 1024, pix: N });
  const goal = target(pixels, m, N, dark), kept = light.reduce((a, b) => a + b, 0) / light.length;
  let deep = 0; for (const v of t) deep = Math.max(deep, v);
  // Both are softened by the same millimetre before comparing, so the count of rays per pixel doesn't matter
  const soft = N / size * 0.5, like = match(blur(light, N, soft), blur(goal, N, soft));
  postMessage({ id, t, n: N, deep, cm3: volume(tris) / 1000, kept, like, light: Float32Array.from(light) });
};

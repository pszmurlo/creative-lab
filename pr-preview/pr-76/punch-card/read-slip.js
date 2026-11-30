// Read one still frame. The local threshold is only for finding the printed ink.
// Keep the original tones for faint pencil and for the corrected photo preview.
function readSlip(image) {
  const { width, height, data } = image;
  const gray = new Uint8Array(width * height);
  const stride = width + 1;
  const sums = new Uint32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      gray[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8;
      row += gray[i];
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row;
    }
  }
  const ink = new Uint8Array(gray.length);
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - 24), bottom = Math.min(height, y + 25);
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - 24), right = Math.min(width, x + 25);
      const sum = sums[bottom * stride + right] - sums[top * stride + right]
                - sums[bottom * stride + left] + sums[top * stride + left];
      ink[y * width + x] = gray[y * width + x] < .84 * sum / ((right - left) * (bottom - top)) - 4;
    }
  }
  const markers = slipMarkers(ink, width, height);
  const template = SlipRhythm;
  const frameError = 'Frame one rhythm margin with all four corner marks and the small orientation dot in focus.';
  if (markers.length < 4 || markers.length > 12) throw new Error(frameError);
  const tone = ([sx, sy]) => {
    const x = Math.round(sx), y = Math.round(sy);
    return x >= 0 && x < width && y >= 0 && y < height ? gray[y * width + x] : NaN;
  };
  const circleSamples = (cx, radius, count) => Array.from({ length: count }, (_, i) => {
    const angle = 2 * Math.PI * i / count;
    return [cx + radius * Math.cos(angle), template.height / 2 + radius * Math.sin(angle)];
  });
  // A filled-in bubble can have an isolated centre too. Accept a quadrilateral
  // only if the orientation dot and all three printed outlines line up.
  for (const project of slipOrientations(markers)) {
    const at = (x, y) => tone(project(x, y));
    const [kx, ky] = template.key;
    if (!(Math.min(at(kx - 9, ky), at(kx + 9, ky)) - at(kx, ky) > 45)) continue;
    const beats = [];
    for (const x of template.beats) {
      const paper = circleSamples(x, template.radius + 6, 24).map(p => at(...p)).sort((m, n) => m - n)[12];
      // Look across the outline's thickness to tolerate a dot of registration error.
      const rim = [template.radius - 2, template.radius, template.radius + 2].map(r =>
        circleSamples(x, r, 24).map(p => at(...p)));
      if (rim[0].filter((_, i) => Math.min(...rim.map(r => r[i])) < paper - 35).length < 15) break;
      let shaded = 0, total = 0;
      for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) {
        if (dx * dx + dy * dy > 100) continue;
        if (at(x + dx, template.height / 2 + dy) < paper - Math.max(17, paper * .10)) shaded++;
        total++;
      }
      beats.push(shaded / total > .25);
    }
    if (beats.length === 3) return { beats, project };
  }
  throw new Error(frameError);
}

function* slipOrientations(markers) {
  for (let a = 0; a < markers.length - 3; a++)
    for (let b = a + 1; b < markers.length - 2; b++)
      for (let c = b + 1; c < markers.length - 1; c++)
        for (let d = c + 1; d < markers.length; d++) {
          const quad = [markers[a], markers[b], markers[c], markers[d]];
          const cx = quad.reduce((s, p) => s + p[0], 0) / 4, cy = quad.reduce((s, p) => s + p[1], 0) / 4;
          quad.sort((p, q) => Math.atan2(p[1] - cy, p[0] - cx) - Math.atan2(q[1] - cy, q[0] - cx));
          for (let first = 0; first < 4; first++) for (const step of [1, -1]) {
            const corners = Array.from({ length: 4 }, (_, i) => quad[(first + step * i + 4) % 4]);
            const project = slipProjection(corners);
            if (project) yield project;
          }
        }
}

function slipMarkers(ink, width, height) {
  // Flood-fill dark components. A finder has a solid island separated by white
  // from the same black ring in all four directions, regardless of rotation.
  const labels = new Int32Array(ink.length), queue = new Int32Array(ink.length);
  const islands = [];
  for (let seed = 0; seed < ink.length; seed++) {
    if (!ink[seed] || labels[seed]) continue;
    let head = 0, end = 1, sx = 0, sy = 0, left = width, right = 0, top = height, bottom = 0;
    const id = seed + 1;
    queue[0] = seed; labels[seed] = id;
    const visit = i => {
      if (ink[i] && !labels[i]) { labels[i] = id; queue[end++] = i; }
    };
    while (head < end) {
      const i = queue[head++], x = i % width, y = (i - x) / width;
      sx += x; sy += y;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
      if (x > 0) visit(i - 1);
      if (x + 1 < width) visit(i + 1);
      if (y > 0) visit(i - width);
      if (y + 1 < height) visit(i + width);
    }
    const w = right - left + 1, h = bottom - top + 1;
    if (Math.min(w, h) >= 3 && Math.max(w, h) < 100 && end >= w * h * .42) {
      islands.push({ x: sx / end, y: sy / end, id, w, h });
    }
  }
  return islands.filter(({ x, y, id, w, h }) => {
    const ix = Math.round(x), iy = Math.round(y);
    if (labels[iy * width + ix] !== id) return false;
    let ring = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let found = false;
      for (let dist = 1; dist <= (dx ? w : h) * 2; dist++) {
        const px = ix + dx * dist, py = iy + dy * dist;
        if (px < 0 || py < 0 || px >= width || py >= height) return false;
        const label = labels[py * width + px];
        if (!label || label === id) continue;
        if (ring && ring !== label) return false;
        ring = label; found = true; break;
      }
      if (!found) return false;
    }
    return true;
  }).map(({ x, y }) => [x, y]);
}

// Map the printed rectangle to the photographed quadrilateral (a homography).
function slipProjection([[x0,y0], [x1,y1], [x2,y2], [x3,y3]]) {
  const ax = x1 - x2, bx = x3 - x2, ay = y1 - y2, by = y3 - y2;
  const dx = x0 - x1 + x2 - x3, dy = y0 - y1 + y2 - y3;
  const det = ax * by - bx * ay;
  if (Math.abs(det) < 1) return null;
  const g = (dx * by - bx * dy) / det, h = (ax * dy - dx * ay) / det;
  if (Math.min(1 + g, 1 + h, 1 + g + h) < .15) return null;
  const { width, height, inset } = SlipRhythm;
  return (x, y) => {
    const u = (x - inset) / (width - 2 * inset), v = (y - inset) / (height - 2 * inset);
    const w = 1 + g * u + h * v;
    return [(x0 + ((1 + g) * x1 - x0) * u + ((1 + h) * x3 - x0) * v) / w,
            (y0 + ((1 + g) * y1 - y0) * u + ((1 + h) * y3 - y0) * v) / w];
  };
}

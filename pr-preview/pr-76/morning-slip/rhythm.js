// Coordinates are in receipt dots at 58 mm. Both paper sizes use this same template.
const SlipRhythm = (() => {
  const width = 336, height = 100;
  const inset = 16, radius = 16;
  const corners = [[inset, inset], [width - inset, inset], [width - inset, height - inset], [inset, height - inset]];
  const beats = [88, 168, 248];
  const key = [48, inset];

  function draw(ctx) {
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, width, height);
    for (const [x, y] of corners) {
      for (const [size, ink] of [[24, 'black'], [16, 'white'], [8, 'black']]) {
        ctx.fillStyle = ink;
        ctx.fillRect(x - size / 2, y - size / 2, size, size);
      }
    }
    // The extra dot identifies beat one even in a rotated or mirrored photo.
    ctx.fillRect(key[0] - 5, key[1] - 5, 10, 10);
    ctx.strokeStyle = 'black';
    ctx.lineWidth = 2;
    ctx.textAlign = 'center';
    ctx.font = '12px monospace';
    beats.forEach((x, i) => {
      ctx.beginPath();
      ctx.arc(x, height / 2, radius, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.fillText(String(i + 1), x, height / 2 + radius + 18);
    });
  }
  return { width, height, inset, radius, corners, beats, key, draw };
})();

// Open /morning-slip/ in playwright-cli, then run-code --filename=tests/morning-slip.playwright.js.
async page => {
  const samples = [];
  for (const width of [58, 80]) {
    await page.locator('#paper').selectOption(String(width));
    await page.waitForFunction(w => document.querySelector('#out').naturalWidth === w, width === 58 ? 384 : 576);
    samples.push(...await page.evaluate(() => {
      const img = document.querySelector('#out'), k = img.naturalWidth / 384;
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      const dark = (x, y) => data[(Math.round(x * k) + c.width * y) * 4] < 50;
      // Find the bottom edge of the two lower finder squares on the actual exported image.
      let bottom = c.height - 1;
      while (bottom && !(dark(40, bottom) && dark(344, bottom) && !dark(192, bottom))) bottom--;
      if (!bottom) throw Error('Missing printed finders');
      const beatY = bottom - 46 * k + 1;
      return Array.from({ length: 9 }, (_, mask) => {
        ctx.drawImage(img, 0, 0);
        for (let i = 0; i < 3; i++) {
          if (!(mask & (1 << i))) continue;
          ctx.fillStyle = '#a5a5a5'; ctx.beginPath();
          ctx.ellipse((112 + 80 * i) * k + 2, beatY + k, 9 * k, 12 * k, .2, 0, 2 * Math.PI); ctx.fill();
        }
        if (mask === 8) { ctx.fillStyle = 'white'; ctx.fillRect(23 * k, bottom - 28 * k, 32 * k, 30 * k); }
        const warped = document.createElement('canvas');
        warped.width = c.width + 100; warped.height = 220 * k;
        const photo = warped.getContext('2d'); photo.fillStyle = '#555'; photo.fillRect(0, 0, warped.width, warped.height);
        // Render a trapezoid scanline by scanline, with perspective foreshortening in both axes.
        for (let y = 0; y < warped.height; y++) {
          const z = 1 / (1 + .35 * y / warped.height);
          photo.drawImage(c, 0, bottom - 165 * k + y * z, c.width, z * z, 30 + y * .19, y, c.width * .75 / z, 1);
        }
        const shadow = photo.createLinearGradient(0, 0, warped.width, 0);
        shadow.addColorStop(0, 'rgba(0,0,0,.38)'); shadow.addColorStop(1, 'transparent');
        photo.fillStyle = shadow; photo.fillRect(0, 0, warped.width, warped.height);
        return { mask, url: warped.toDataURL('image/jpeg', .78) };
      });
    }));
  }
  await page.getByRole('link', { name: 'Punch-Card Box' }).click();
  await page.evaluate(() => {
    const start = OscillatorNode.prototype.start;
    window.noteStarts = [];
    OscillatorNode.prototype.start = function (time) {
      if (Math.abs(this.frequency.value - 523.25) < 1) window.noteStarts.push(time);
      return start.call(this, time);
    };
  });
  for (const { mask, url } of samples) {
    await page.evaluate(async url => {
      const file = new File([await (await fetch(url)).blob()], 'slip.jpg', { type: 'image/jpeg' });
      const transfer = new DataTransfer(); transfer.items.add(file);
      const input = document.querySelector('#slip-file');
      input.files = transfer.files; input.dispatchEvent(new Event('change'));
    }, url);
    await page.waitForFunction(() => !document.querySelector('#status').textContent.includes('Reading photo'));
    if (mask === 8) {
      if (await page.locator('#slip-result').isVisible()) throw Error('Accepted missing corner');
      continue;
    }
    if (!await page.locator('#slip-result').isVisible()) throw Error('Rejected mask ' + mask + ': ' + await page.locator('#status').innerText());
    const beats = await page.locator('#slip-beats li').allTextContents();
    const actual = beats.reduce((n, s, i) => n + (s.includes('Play') ? 1 << i : 0), 0);
    if (actual !== mask) throw Error('Expected ' + mask + ', got ' + actual);
    if (mask === 5) {
      await page.locator('#slip-play').click();
      const starts = await page.evaluate(() => window.noteStarts.splice(0));
      if (starts.length !== 2 || Math.abs(starts[1] - starts[0] - 120 / 118) > .001) throw Error('Wrong note timing');
      await page.locator('#slip-play').click();
    }
  }
  // Supply the camera with a real MediaStream carrying a generated image.
  await page.evaluate(async url => {
    const img = new Image(); img.src = url; await img.decode();
    const frame = document.createElement('canvas'); frame.width = img.width; frame.height = img.height;
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = frame.captureStream(10);
      frame.getContext('2d').drawImage(img, 0, 0);
      window.testTrack = stream.getVideoTracks()[0];
      return stream;
    };
  }, samples[5].url);
  await page.locator('#slip-cam').click();
  await page.locator('#slip-capture').click();
  if (!await page.locator('#slip-result').isVisible() || await page.evaluate(() => window.testTrack.readyState) !== 'ended') throw Error('Camera capture failed');
  return 'Passed both receipt widths, all eight patterns, playback and missing-corner rejection.';
}

// All three demos use modeled reflections. Times are seconds after the direct sound.
export const rooms = [
  {name: 'Timber cabin', tail: .26, taps: [[.012, .25], [.029, .13]], diffuse: .10, brightness: .18},
  {name: 'Tiled pool', tail: 1.35, taps: [[.073, .62], [.149, .42], [.224, .28], [.300, .16]], diffuse: .60, brightness: .9},
  {name: 'Stone abbey', tail: 2.9, taps: [[.103, .41], [.187, .34], [.271, .27]], diffuse: 1.5, brightness: .42},
];
const rate = 44100;

async function musicBox() {
  const ctx = new OfflineAudioContext(1, 3 * rate, rate);
  const score = [[0, 72], [.31, 76], [.62, 79], [1.08, 83], [1.4, 79], [1.87, 76], [2.17, 74]];
  for (const [time, midi] of score) {
    const fundamental = 440 * 2 ** ((midi - 69) / 12);
    // A plucked steel tine has short, inharmonic overtones above the ringing fundamental.
    for (const [ratio, level, decay] of [[1, .32, .8], [2.92, .10, .19], [6.27, .045, .065]]) {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.frequency.value = fundamental * ratio;
      gain.gain.setValueAtTime(0, time);
      gain.gain.linearRampToValueAtTime(level, time + .003);
      gain.gain.exponentialRampToValueAtTime(.00001, time + decay);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(time);
      oscillator.stop(time + decay);
    }
  }
  return ctx.startRendering();
}

function modeledResponse(ctx, room, seed) {
  const response = ctx.createBuffer(2, Math.ceil(room.tail * rate), rate);
  for (let channel = 0; channel < 2; channel++) {
    const data = response.getChannelData(channel);
    let filtered = 0;
    let energy = 0;
    for (let i = Math.round(room.taps[0][0] * rate); i < data.length; i++) {
      seed = (seed * 16807) % 2147483647;
      filtered += room.brightness * (seed / 2147483647 * 2 - 1 - filtered);
      data[i] = filtered * Math.exp(-6.9 * i / data.length);
      energy += data[i] ** 2;
    }
    const scale = room.diffuse / Math.sqrt(energy);
    for (let i = 0; i < data.length; i++) data[i] *= scale;
    data[0] = 1;
    for (const [delay, level] of room.taps) data[Math.round((delay + channel * .002) * rate)] += level;
  }
  return response;
}

// Use the strongest transient and its decay. Discard leading audio and stop at the noise floor.
export function clapResponse(decoded) {
  const input = decoded.getChannelData(0);
  let peak = 0;
  let peakIndex = 0;
  let energy = 0;
  for (let i = 0; i < input.length; i++) {
    energy += input[i] ** 2;
    if (Math.abs(input[i]) > peak) {
      peak = Math.abs(input[i]);
      peakIndex = i;
    }
  }
  if (peak < .018 || peak < 5 * Math.sqrt(energy / input.length)) {
    throw new Error('No clear clap came through. Try again in a quiet room.');
  }
  const start = Math.max(0, peakIndex - Math.round(rate * .003));
  const maxEnd = Math.min(start + Math.round(rate * 1.8), input.length);
  if (maxEnd - peakIndex < .12 * rate) throw new Error('Clap a little earlier so the echo can be captured.');
  const windowSize = Math.round(.03 * rate);
  let end = Math.min(peakIndex + windowSize, maxEnd);
  let quietWindows = 0;
  for (let pos = peakIndex; pos < maxEnd && quietWindows < 3; pos += windowSize) {
    let sum = 0;
    const limit = Math.min(maxEnd, pos + windowSize);
    for (let i = pos; i < limit; i++) sum += input[i] ** 2;
    quietWindows = Math.sqrt(sum / (limit - pos)) < peak * .002 ? quietWindows + 1 : 0;
    if (!quietWindows) end = limit;
  }
  const data = input.slice(start, end);
  let power = 0;
  for (let i = 0; i < data.length; i++) {
    data[i] *= Math.min(1, (data.length - i) / (rate * .015));
    power += data[i] ** 2;
  }
  const gain = 1 / Math.sqrt(power);
  for (let i = 0; i < data.length; i++) data[i] *= gain;
  return data;
}

let phrase;
export async function renderPostcard(clap) {
  phrase ??= musicBox();
  const dry = await phrase;
  const stops = clap ? [...rooms, {name: 'Your room', tail: clap.length / rate}] : rooms;
  const starts = [];
  let frames = 0;
  for (const room of stops) {
    starts.push(frames / rate);
    frames += dry.length + Math.ceil((room.tail + .12) * rate);
  }
  const ctx = new OfflineAudioContext(2, frames, rate);
  stops.forEach((room, i) => {
    const player = ctx.createBufferSource();
    player.buffer = dry;
    const reverb = ctx.createConvolver();
    reverb.normalize = false;
    if (i < rooms.length) {
      reverb.buffer = modeledResponse(ctx, room, 103 + i);
    } else {
      const response = ctx.createBuffer(1, clap.length, rate);
      response.copyToChannel(clap, 0);
      reverb.buffer = response;
      const direct = ctx.createGain();
      direct.gain.value = .4;
      player.connect(direct).connect(ctx.destination);
    }
    player.connect(reverb).connect(ctx.destination);
    player.start(starts[i]);
  });
  const buffer = await ctx.startRendering();
  return {file: encodeWav(buffer, clap ? 'with-my-room' : 'three-rooms'), starts, stops, duration: buffer.duration};
}

function encodeWav(buffer, suffix) {
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const byteLength = buffer.length * 4;
  const out = new DataView(new ArrayBuffer(44 + byteLength));
  function label(offset, value) {
    for (let i = 0; i < value.length; i++) out.setUint8(offset + i, value.charCodeAt(i));
  }
  label(0, 'RIFF');
  out.setUint32(4, 36 + byteLength, true);
  label(8, 'WAVE');
  label(12, 'fmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 2, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * 4, true);
  out.setUint16(32, 4, true);
  out.setUint16(34, 16, true);
  label(36, 'data');
  out.setUint32(40, byteLength, true);
  let peak = 0;
  for (let i = 0; i < left.length; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  const gain = .89 * 32767 / (peak || 1);
  for (let i = 0; i < left.length; i++) {
    out.setInt16(44 + i * 4, Math.round(left[i] * gain), true);
    out.setInt16(46 + i * 4, Math.round(right[i] * gain), true);
  }
  return new File([out.buffer], 'acoustic-postcard-' + suffix + '.wav', {type: 'audio/wav'});
}

export async function decodeClap(blob) {
  const ctx = new OfflineAudioContext(1, 1, rate);
  return clapResponse(await ctx.decodeAudioData(await blob.arrayBuffer()));
}

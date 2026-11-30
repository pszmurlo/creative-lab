(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.WorldRadio = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const clamp = (n, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
  const mix = (a, b, t) => a + (b - a) * t;

  function areaOfRing(ring) {
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      a += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
    }
    return Math.abs(a / 2);
  }

  function pointInPolygon(rings, x, y) {
    let inside = false;
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  }

  function distanceToSegmentSquared(x, y, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const d = dx * dx + dy * dy;
    if (!d) return (x - a[0]) ** 2 + (y - a[1]) ** 2;
    const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / d, 0, 1);
    return (x - (a[0] + t * dx)) ** 2 + (y - (a[1] + t * dy)) ** 2;
  }

  function distanceToRingsSquared(x, y, rings) {
    if (pointInPolygon(rings, x, y)) return 0;
    let best = Infinity;
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        best = Math.min(best, distanceToSegmentSquared(x, y, ring[j], ring[i]));
      }
    }
    return best;
  }

  function boundsOfRings(rings) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const ring of rings) for (const [x, y] of ring) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    return [x0, y0, x1, y1];
  }

  function preparePolygons(polygons) {
    return polygons.map(rings => ({ rings, bounds: boundsOfRings(rings) }));
  }

  const ROAD_WEIGHT = {
    motorway: 1, trunk: 1, primary: .94, secondary: .82, tertiary: .72, minor: .58,
    residential: .42, service: .32, track: .24, path: .18, cycleway: .15
  };

  function createSceneSampler(data) {
    const R = data.R;
    const buildings = data.buildings.map(building => {
      const footprint = areaOfRing(building.rings[0]);
      return { ...building, footprint, radius: clamp(14 + Math.sqrt(footprint) * .55, 24, 78) };
    });
    const roads = data.roads.map(road => ({
      ...road,
      weight: ROAD_WEIGHT[road.cls] || .3,
      minX: Math.min(road.a[0], road.b[0]), maxX: Math.max(road.a[0], road.b[0]),
      minY: Math.min(road.a[1], road.b[1]), maxY: Math.max(road.a[1], road.b[1])
    }));
    const green = preparePolygons(data.green);
    const water = preparePolygons(data.water);
    const maxHeight = Math.max(12, ...buildings.map(b => b.h));
    const quantum = Math.max(12, R / 12);
    const cache = new Map();

    function coverage(polygons, x, y, falloff) {
      let nearest = Infinity;
      for (const polygon of polygons) {
        const [x0, y0, x1, y1] = polygon.bounds;
        if (x < x0 - falloff * 2 || x > x1 + falloff * 2 || y < y0 - falloff * 2 || y > y1 + falloff * 2) continue;
        const d2 = distanceToRingsSquared(x, y, polygon.rings);
        if (!d2) return 1;
        nearest = Math.min(nearest, d2);
      }
      return Number.isFinite(nearest) ? Math.exp(-nearest / (2 * falloff * falloff)) : 0;
    }

    function raw(ix, iy) {
      const key = `${ix},${iy}`;
      if (cache.has(key)) return cache.get(key);
      const x = ix * quantum, y = iy * quantum;
      let influence = 0, weightedHeight = 0, weightedFootprint = 0, panX = 0;
      let nearest = null, nearestWeight = -1;
      for (const building of buildings) {
        const dx = building.cx - x, dy = building.cy - y;
        const sigma = building.radius + 18;
        const weight = Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
        if (weight < .018) continue;
        const importance = weight * clamp(.35 + Math.sqrt(building.footprint) / 28, .35, 1.25);
        influence += importance;
        const height = clamp(Math.log(Math.max(3, building.h) / 3) / Math.log(maxHeight / 3), 0, 1);
        weightedHeight += height * importance;
        weightedFootprint += clamp(Math.sqrt(building.footprint) / 70, 0, 1) * importance;
        panX += clamp(dx / 95, -1, 1) * importance;
        if (importance > nearestWeight) { nearestWeight = importance; nearest = { height, footprint: building.footprint, x: dx, y: dy }; }
      }

      let road = 0, roadClass = 'path';
      for (const segment of roads) {
        const margin = 64;
        if (x < segment.minX - margin || x > segment.maxX + margin || y < segment.minY - margin || y > segment.maxY + margin) continue;
        const d2 = distanceToSegmentSquared(x, y, segment.a, segment.b);
        const sigma = segment.weight > .7 ? 48 : 34;
        const value = Math.exp(-d2 / (2 * sigma * sigma)) * segment.weight;
        if (value > road) { road = value; roadClass = segment.cls; }
      }

      const greenValue = coverage(green, x, y, 52);
      const waterValue = coverage(water, x, y, 46);
      const density = 1 - Math.exp(-influence * .72);
      const scene = {
        density, height: influence ? weightedHeight / influence : .2,
        footprint: influence ? weightedFootprint / influence : 0,
        road: clamp(road), roadClass,
        green: clamp(greenValue), water: clamp(waterValue),
        pan: influence ? clamp(panX / influence, -1, 1) : clamp(x / R, -1, 1),
        nearestHeight: nearest ? nearest.height : .2,
        nearestFootprint: nearest ? clamp(Math.sqrt(nearest.footprint) / 70, 0, 1) : 0,
        x, y, seed: Math.abs(Math.sin(ix * 12.9898 + iy * 78.233) * 43758.5453) % 1
      };
      if (cache.size >= 720) cache.delete(cache.keys().next().value);
      cache.set(key, scene);
      return scene;
    }

    function sample(x, y) {
      x = clamp(x, -R, R); y = clamp(y, -R, R);
      const gx = x / quantum, gy = y / quantum;
      const ix = Math.floor(gx), iy = Math.floor(gy), tx = gx - ix, ty = gy - iy;
      const a = raw(ix, iy), b = raw(ix + 1, iy), c = raw(ix, iy + 1), d = raw(ix + 1, iy + 1);
      const bilerp = key => mix(mix(a[key], b[key], tx), mix(c[key], d[key], tx), ty);
      const candidates = [a, b, c, d].sort((one, two) =>
        (two.density + two.road + two.green + two.water) - (one.density + one.road + one.green + one.water));
      const result = { roadClass: candidates[0].roadClass, x, y };
      for (const key of ['density', 'height', 'footprint', 'road', 'green', 'water', 'pan', 'nearestHeight', 'nearestFootprint', 'seed']) {
        result[key] = bilerp(key);
      }
      return result;
    }

    return { sample, cellSize: quantum, cacheSize: () => cache.size };
  }

  function sceneKind(scene) {
    if (scene.water > .52) return 'water';
    if (scene.green > .55) return 'green';
    if (scene.road > .55) return 'road';
    if (scene.density > .62) return 'dense';
    if (scene.density > .23) return 'block';
    return 'open';
  }

  function describeScene(scene) {
    const kind = {
      water: 'open water texture', green: 'park texture', road: 'road rhythm',
      dense: 'dense high-rise rhythm', block: 'street-scale harmony', open: 'open, sparse texture'
    }[sceneKind(scene)];
    const material = scene.height > .66 ? 'tall forms, low notes' : scene.height < .34 ? 'low forms, higher notes' : 'mid-rise tones';
    return `${kind}; ${material}`;
  }

  function noteForScene(scene, scaleSteps, beat) {
    const steps = scaleSteps.length ? scaleSteps : [0, 2, 4, 7, 9];
    const variation = Math.abs(Math.sin((beat + 1) * 17.17 + scene.seed * 31.7));
    const register = Math.round((1 - scene.nearestHeight) * 2 + variation);
    const step = Math.floor(variation * steps.length);
    const octave = clamp(register, 0, 3) | 0;
    return { midi: 45 + octave * 12 + steps[Math.min(step, steps.length - 1)], velocity: clamp(.1 + scene.density * .7 + variation * .16) };
  }

  function appendRoute(route, x, y, minDistance = 10, maxPoints = 180) {
    const previous = route[route.length - 1];
    if (previous && Math.hypot(x - previous.x, y - previous.y) < minDistance) return route;
    const next = route.concat({ x, y });
    if (next.length <= maxPoints) return next;
    const reduced = [];
    for (let i = 0; i < maxPoints; i++) reduced.push(next[Math.round(i * (next.length - 1) / (maxPoints - 1))]);
    return reduced;
  }

  function sampleRoute(route, progress) {
    if (!route.length) return { x: 0, y: 0 };
    if (route.length === 1) return { ...route[0] };
    const p = clamp(progress) * (route.length - 1);
    const i = Math.floor(p), next = Math.min(route.length - 1, i + 1), t = p - i;
    return { x: mix(route[i].x, route[next].x, t), y: mix(route[i].y, route[next].y, t) };
  }

  function wavBlob(buffer, seconds) {
    const channels = 2, rate = buffer.sampleRate;
    const samples = Math.min(buffer.length, Math.max(0, Math.ceil(seconds * rate)));
    const view = new DataView(new ArrayBuffer(44 + samples * channels * 2));
    const word = (offset, value) => [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
    word(0, 'RIFF'); view.setUint32(4, 36 + samples * channels * 2, true); word(8, 'WAVE'); word(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true);
    view.setUint32(24, rate, true); view.setUint32(28, rate * channels * 2, true);
    view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true); word(36, 'data');
    view.setUint32(40, samples * channels * 2, true);
    const left = buffer.getChannelData(0), right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
    let offset = 44;
    for (let i = 0; i < samples; i++) for (const channel of [left, right]) {
      const value = clamp(channel[i], -1, 1);
      view.setInt16(offset, value < 0 ? value * 0x8000 : value * 0x7fff, true); offset += 2;
    }
    return new Blob([view], { type: 'audio/wav' });
  }

  return { clamp, areaOfRing, pointInPolygon, createSceneSampler, sceneKind, describeScene, noteForScene, appendRoute, sampleRoute, wavBlob };
});

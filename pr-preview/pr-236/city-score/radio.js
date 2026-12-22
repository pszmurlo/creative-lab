(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.CityScoreRadio = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function pip(rings, x, y) {
    let inside = false;
    for (const r of rings) {
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [xi, yi] = r[i], [xj, yj] = r[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
          inside = !inside;
        }
      }
    }
    return inside;
  }

  function pointToSegDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-9) return Math.hypot(px - ax, py - ay);
    const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1);
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  const ROAD_WEIGHT = {
    motorway: 1.0,
    trunk: 0.95,
    primary: 0.9,
    secondary: 0.8,
    tertiary: 0.7,
    minor: 0.55,
    residential: 0.5,
    service: 0.35,
  };

  function sampleSpatialScene(data, x, y, cache) {
    if (!data || !Number.isFinite(data.R) || data.R <= 0) {
      return {
        x: 0, y: 0, buildingCount: 0, buildingDensity: 0, meanHeight: 0, maxHeight: 12,
        roadProximity: 0, roadClass: null, greenCoverage: 0, waterCoverage: 0,
        stereoPan: 0, nearbyBuildings: [],
      };
    }
    const R = data.R;
    const cx = clamp(Number(x) || 0, -R, R);
    const cy = clamp(Number(y) || 0, -R, R);

    // 4m spatial quantization cache
    const key = `${Math.round(cx / 4)},${Math.round(cy / 4)}`;
    if (cache && cache.has(key)) return cache.get(key);

    const senseR = Math.max(45, R * 0.35);
    const buildings = Array.isArray(data.buildings) ? data.buildings : [];
    const roads = Array.isArray(data.roads) ? data.roads : [];
    const green = Array.isArray(data.green) ? data.green : [];
    const water = Array.isArray(data.water) ? data.water : [];

    let maxHeight = 12;
    for (const b of buildings) {
      if (Number.isFinite(b.h) && b.h > maxHeight) maxHeight = b.h;
    }

    const nearby = [];
    let sumH = 0;
    let panAccum = 0;
    let panWeight = 0;

    for (const b of buildings) {
      const dist = Math.hypot((b.cx || 0) - cx, (b.cy || 0) - cy);
      if (dist <= senseR) {
        const w = 1 - dist / senseR;
        const h = Number.isFinite(b.h) ? Math.max(3, b.h) : 8;
        nearby.push({ b, dist, h, dx: (b.cx || 0) - cx });
        sumH += h;
        panAccum += clamp(((b.cx || 0) - cx) / senseR, -1, 1) * w;
        panWeight += w;
      }
    }
    nearby.sort((a, b) => a.dist - b.dist);

    const buildingCount = nearby.length;
    const buildingDensity = clamp(buildingCount / 18, 0, 1);
    const meanHeight = buildingCount ? sumH / buildingCount : 0;

    // Road proximity
    let bestRoad = 0;
    let bestRoadClass = null;
    const roadSense = Math.max(28, R * 0.18);
    for (const r of roads) {
      if (!r || !r.a || !r.b) continue;
      const d = pointToSegDist(cx, cy, r.a[0], r.a[1], r.b[0], r.b[1]);
      if (d < roadSense) {
        const wt = ROAD_WEIGHT[r.cls] ?? 0.45;
        const score = (1 - d / roadSense) * wt;
        if (score > bestRoad) {
          bestRoad = score;
          bestRoadClass = r.cls || 'road';
        }
      }
    }

    // 9-point local disc sample for green & water coverage
    const sampleR = Math.max(18, R * 0.12);
    const offsets = [[0, 0]];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      offsets.push([Math.cos(a) * sampleR, Math.sin(a) * sampleR]);
    }
    let gHits = 0, wHits = 0;
    for (const [ox, oy] of offsets) {
      const sx = cx + ox, sy = cy + oy;
      if (green.some(poly => pip(poly, sx, sy))) gHits++;
      if (water.some(poly => pip(poly, sx, sy))) wHits++;
    }

    const posPan = clamp(cx / R, -1, 1) * 0.45;
    const featPan = panWeight > 0 ? (panAccum / panWeight) * 0.55 : 0;
    const stereoPan = clamp(posPan + featPan, -0.9, 0.9);

    const scene = {
      x: cx,
      y: cy,
      buildingCount,
      buildingDensity,
      meanHeight,
      maxHeight,
      roadProximity: clamp(bestRoad, 0, 1),
      roadClass: bestRoadClass,
      greenCoverage: gHits / offsets.length,
      waterCoverage: wHits / offsets.length,
      stereoPan,
      nearbyBuildings: nearby.slice(0, 6),
    };

    if (cache) {
      if (cache.size > 800) cache.clear();
      cache.set(key, scene);
    }
    return scene;
  }

  function appendRoutePoint(route, x, y, maxPts) {
    const cap = maxPts || 120;
    const list = Array.isArray(route) ? route : [];
    const last = list[list.length - 1];
    if (!last || Math.hypot(x - last[0], y - last[1]) >= 3) {
      list.push([x, y]);
      if (list.length > cap) list.shift();
    }
    return list;
  }

  function interpolateRoute(route, tNorm) {
    if (!Array.isArray(route) || !route.length) return [0, 0];
    if (route.length === 1) return [route[0][0], route[0][1]];
    const t = clamp(Number(tNorm) || 0, 0, 1);
    const pos = t * (route.length - 1);
    const i0 = Math.floor(pos);
    const i1 = Math.min(route.length - 1, i0 + 1);
    const frac = pos - i0;
    return [
      route[i0][0] + (route[i1][0] - route[i0][0]) * frac,
      route[i0][1] + (route[i1][1] - route[i0][1]) * frac,
    ];
  }

  function pickRadioVoice(scene, scaleSteps, stepIdx) {
    const sc = Array.isArray(scaleSteps) && scaleSteps.length ? scaleSteps : [0, 2, 4, 7, 9];
    const notesTotal = sc.length * 3;
    const bList = scene.nearbyBuildings || [];
    const pick = bList.length ? bList[stepIdx % bList.length] : null;
    const h = pick ? pick.h : (scene.meanHeight || 6);
    const maxH = Math.max(12, scene.maxHeight || 12);
    const hn = clamp(Math.log(Math.max(3, h) / 3) / Math.log(maxH / 3), 0, 1);
    const idx = Math.round((1 - hn) * (notesTotal - 1));
    const midi = 45 + Math.floor(idx / sc.length) * 12 + sc[idx % sc.length];
    const vel = clamp(0.22 + scene.buildingDensity * 0.58, 0.18, 0.9);
    const pan = pick
      ? clamp(scene.stereoPan * 0.5 + clamp(pick.dx / 60, -1, 1) * 0.45, -0.85, 0.85)
      : scene.stereoPan;
    const cutoffHz = Math.round(700 + 2600 * (0.25 + scene.buildingDensity * 0.75));
    return { midi, vel, pan, cutoffHz, dur: 0.45 + (1 - scene.buildingDensity) * 0.7 };
  }

  // Which steps sound, shared by the live mix and the WAV
  const RING_CHANCE = { calm: 0.55, balanced: 0.75, lively: 0.92 };
  function buildingRings(scene, density, stepIdx) {
    return scene.buildingCount > 0 && ((stepIdx * 37) % 100) / 100 < (RING_CHANCE[density] ?? RING_CHANCE.balanced);
  }
  function roadTicks(scene, stepIdx) {
    return scene.roadProximity > 0.25 && stepIdx % 2 === 0;
  }
  function roadTickHz(scene) {
    return 3200 + scene.roadProximity * 3500;
  }

  function describeScene(scene) {
    const parts = [];
    if (scene.buildingCount > 0) {
      parts.push(`${scene.buildingCount} nearby building${scene.buildingCount === 1 ? '' : 's'} (avg ${Math.round(scene.meanHeight)} m)`);
    } else {
      parts.push('open air');
    }
    if (scene.roadProximity > 0.35) parts.push('road pulse');
    if (scene.greenCoverage > 0.15) parts.push('park pad');
    if (scene.waterCoverage > 0.15) parts.push('water shimmer');
    return parts.join(' · ');
  }

  return {
    sampleSpatialScene,
    appendRoutePoint,
    interpolateRoute,
    pickRadioVoice,
    buildingRings,
    roadTicks,
    roadTickHz,
    describeScene,
  };
}));

// Shared, dependency-free polyline compiler/exporter for browser and Node.
// Document contract: { widthMm, heightMm, layers: [{ id, name, color, pen, strokeWidthMm }],
// paths: [{ layer, points: [[x, y]] }] }; `units: "pt"` is also accepted for either the document or a path.
// `compile(document, { simplifyMm, scale, offsetX, offsetY })` returns ordered paths/statistics for
// `toSvg(compiled, { ariaLabel, afterLayersSvg })` or `toHpgl(compiled)`.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PlotterPipeline = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MM_PER_POINT = 25.4 / 72;
  const HPGL_UNITS_PER_MM = 40;
  const LIMITS = Object.freeze({
    maxPageMm: 10000,
    maxPaths: 20000,
    maxPoints: 1000000,
    maxPointsPerPath: 250000,
    maxSimplificationChecks: 10000000,
  });
  const EPSILON = 1e-7;

  function unitFactor(unit) {
    if (!unit || unit === 'mm') return 1;
    if (unit === 'pt' || unit === 'point' || unit === 'points') return MM_PER_POINT;
    throw new Error(`Unknown geometry unit "${unit}"; use "mm" or "pt"`);
  }

  function finite(name, value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${name} must be a finite number`);
    return value;
  }

  function limit(options, name) {
    const requested = options[name];
    if (requested === undefined) return LIMITS[name];
    const value = finite(`limits.${name}`, requested);
    if (value <= 0 || !Number.isInteger(value) || value > LIMITS[name]) {
      throw new Error(`limits.${name} must be an integer from 1 to ${LIMITS[name]}`);
    }
    return value;
  }

  function pageMeasure(page, source, key) {
    const mmKey = key + 'Mm';
    if (page[mmKey] !== undefined) return finite(`page.${mmKey}`, page[mmKey]);
    if (source[mmKey] !== undefined) return finite(`document.${mmKey}`, source[mmKey]);
    const value = finite(`page.${key}`, page[key]);
    const factor = unitFactor(page.units || source.units || 'mm');
    return value * factor;
  }

  function distance(a, b) {
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  }

  function pointSegmentDistanceSquared(point, start, end) {
    const dx = end[0] - start[0], dy = end[1] - start[1];
    if (dx === 0 && dy === 0) {
      return (point[0] - start[0]) ** 2 + (point[1] - start[1]) ** 2;
    }
    const t = Math.max(0, Math.min(1,
      ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / (dx * dx + dy * dy)));
    const x = start[0] + t * dx, y = start[1] + t * dy;
    return (point[0] - x) ** 2 + (point[1] - y) ** 2;
  }

  function simplifyPolyline(points, toleranceMm, maxChecks = LIMITS.maxSimplificationChecks) {
    if (!points.length || toleranceMm <= 0) return points.map(point => point.slice());
    if (points.length <= 2) return points.map(point => point.slice());

    const keep = new Uint8Array(points.length);
    keep[0] = 1; keep[points.length - 1] = 1;
    const stack = [[0, points.length - 1]];
    const threshold = toleranceMm * toleranceMm;
    let checks = 0;

    while (stack.length) {
      const [start, end] = stack.pop();
      let farthest = -1, farthestDistance = threshold;
      for (let index = start + 1; index < end; index++) {
        checks++;
        if (checks > maxChecks) throw new Error('Path simplification exceeded the configured complexity limit');
        const squared = pointSegmentDistanceSquared(points[index], points[start], points[end]);
        if (squared > farthestDistance) {
          farthest = index;
          farthestDistance = squared;
        }
      }
      if (farthest !== -1) {
        keep[farthest] = 1;
        if (farthest - start > 1) stack.push([start, farthest]);
        if (end - farthest > 1) stack.push([farthest, end]);
      }
    }

    return points.filter((_, index) => keep[index]).map(point => point.slice());
  }

  function polylineLength(points) {
    let total = 0;
    for (let index = 1; index < points.length; index++) total += distance(points[index - 1], points[index]);
    return total;
  }

  function normaliseLayers(rawLayers, rawPaths) {
    let source = rawLayers;
    if (!Array.isArray(source)) throw new Error('document.layers must be an array');
    if (!source.length && rawPaths.length) {
      const seen = new Set();
      source = rawPaths.map((path, index) => {
        if (!path || typeof path !== 'object') throw new Error(`paths[${index}] must be an object`);
        return String(path.layer ?? 'default');
      })
        .filter(id => !seen.has(id) && Boolean(seen.add(id)))
        .map((id, index) => ({ id, name: id, color: '#111111', pen: index + 1 }));
    }

    const ids = new Set();
    return source.map((layer, index) => {
      if (!layer || typeof layer !== 'object') throw new Error(`layers[${index}] must be an object`);
      const id = String(layer.id ?? index + 1);
      if (!id) throw new Error(`layers[${index}].id cannot be empty`);
      if (ids.has(id)) throw new Error(`Duplicate layer id "${id}"`);
      ids.add(id);
      const pen = finite(`layers[${index}].pen`, layer.pen === undefined ? index + 1 : layer.pen);
      if (!Number.isInteger(pen) || pen < 1 || pen > 99) throw new Error(`layers[${index}].pen must be an integer from 1 to 99`);
      const color = String(layer.color || '#111111');
      if (/[\u0000-\u001f\u007f"<>]/.test(color)) throw new Error(`layers[${index}].color contains invalid characters`);
      const strokeWidthMm = finite(`layers[${index}].strokeWidthMm`, layer.strokeWidthMm ?? 0.25);
      if (strokeWidthMm <= 0) throw new Error(`layers[${index}].strokeWidthMm must be greater than zero`);
      return {
        id,
        name: String(layer.name || id),
        color,
        pen,
        strokeWidthMm,
        paths: [],
      };
    });
  }

  function compile(document, options = {}) {
    if (!document || typeof document !== 'object') throw new Error('A plot document is required');
    const page = document.page || document;
    const widthMm = pageMeasure(page, document, 'width');
    const heightMm = pageMeasure(page, document, 'height');
    if (widthMm <= 0 || heightMm <= 0) throw new Error('Page width and height must be greater than zero');
    if (widthMm > LIMITS.maxPageMm || heightMm > LIMITS.maxPageMm) {
      throw new Error(`Page dimensions cannot exceed ${LIMITS.maxPageMm} mm`);
    }

    const rawPaths = document.paths === undefined ? [] : document.paths;
    if (!Array.isArray(rawPaths)) throw new Error('document.paths must be an array');
    const limits = {
      maxPaths: limit(options, 'maxPaths'),
      maxPoints: limit(options, 'maxPoints'),
      maxPointsPerPath: limit(options, 'maxPointsPerPath'),
      maxSimplificationChecks: limit(options, 'maxSimplificationChecks'),
    };
    if (rawPaths.length > limits.maxPaths) throw new Error(`Drawing has ${rawPaths.length} paths; limit is ${limits.maxPaths}`);

    const scale = finite('scale', options.scale ?? 1);
    const offsetX = finite('offsetX', options.offsetX ?? 0);
    const offsetY = finite('offsetY', options.offsetY ?? 0);
    const simplifyMm = finite('simplifyMm', options.simplifyMm ?? 0);
    if (scale <= 0) throw new Error('scale must be greater than zero');
    if (simplifyMm < 0) throw new Error('simplifyMm cannot be negative');

    const rawLayers = document.layers === undefined ? [] : document.layers;
    if (!Array.isArray(rawLayers)) throw new Error('document.layers must be an array');
    if (rawLayers.length > limits.maxPaths) throw new Error(`Drawing has ${rawLayers.length} layers; limit is ${limits.maxPaths}`);
    const layers = normaliseLayers(rawLayers, rawPaths);
    const byId = new Map(layers.map(layer => [layer.id, layer]));
    const warnings = [];
    let sourcePointCount = 0, skippedPaths = 0;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

    for (let pathIndex = 0; pathIndex < rawPaths.length; pathIndex++) {
      const path = rawPaths[pathIndex];
      if (!path || typeof path !== 'object') throw new Error(`paths[${pathIndex}] must be an object`);
      if (!Array.isArray(path.points)) throw new Error(`paths[${pathIndex}].points must be an array`);
      if (path.points.length > limits.maxPointsPerPath) {
        throw new Error(`paths[${pathIndex}] has ${path.points.length} points; limit is ${limits.maxPointsPerPath}`);
      }
      sourcePointCount += path.points.length;
      if (sourcePointCount > limits.maxPoints) throw new Error(`Drawing exceeds the ${limits.maxPoints}-point limit`);

      const layerId = String(path.layer ?? layers[0]?.id ?? 'default');
      const layer = byId.get(layerId);
      if (!layer) throw new Error(`paths[${pathIndex}] references unknown layer "${layerId}"`);
      if (path.points.length < 2) {
        skippedPaths++;
        continue;
      }

      const factor = unitFactor(path.units || document.units || page.units || 'mm');
      const transformed = path.points.map((point, pointIndex) => {
        if (!Array.isArray(point) || point.length < 2) {
          throw new Error(`paths[${pathIndex}].points[${pointIndex}] must be a coordinate pair`);
        }
        const sourceX = finite(`paths[${pathIndex}].points[${pointIndex}][0]`, point[0]) * factor;
        const sourceY = finite(`paths[${pathIndex}].points[${pointIndex}][1]`, point[1]) * factor;
        const x = (sourceX - widthMm / 2) * scale + widthMm / 2 + offsetX;
        const y = (sourceY - heightMm / 2) * scale + heightMm / 2 + offsetY;
        if (x < -EPSILON || y < -EPSILON || x > widthMm + EPSILON || y > heightMm + EPSILON) {
          throw new Error(
            `paths[${pathIndex}].points[${pointIndex}] at ${x.toFixed(3)},${y.toFixed(3)} mm is outside the ${widthMm} × ${heightMm} mm page`
          );
        }
        return [x, y];
      });

      const points = simplifyPolyline(transformed, simplifyMm, limits.maxSimplificationChecks);
      for (const [x, y] of points) {
        minX = Math.min(minX, x); minY = Math.min(minY, y);
        maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      }
      layer.paths.push({ layer: layerId, points, sourceIndex: pathIndex });
    }

    if (skippedPaths) warnings.push(`${skippedPaths} empty or one-point path${skippedPaths === 1 ? ' was' : 's were'} skipped`);
    const orderedPaths = layers.flatMap(layer => layer.paths);
    const pathCount = orderedPaths.length;
    const pointCount = orderedPaths.reduce((sum, path) => sum + path.points.length, 0);
    let inkMm = 0, travelMm = 0, previousEnd = null;
    const layerStats = layers.map(layer => {
      let layerInkMm = 0, layerTravelMm = 0;
      for (const path of layer.paths) {
        const length = polylineLength(path.points);
        const travel = previousEnd ? distance(previousEnd, path.points[0]) : 0;
        layerInkMm += length;
        layerTravelMm += travel;
        inkMm += length;
        travelMm += travel;
        previousEnd = path.points[path.points.length - 1];
      }
      return { id: layer.id, pathCount: layer.paths.length, pointCount: layer.paths.reduce((sum, path) => sum + path.points.length, 0), inkMm: layerInkMm, travelMm: layerTravelMm };
    });

    return {
      kind: 'creative-lab-plotter-document',
      page: { widthMm, heightMm },
      layers,
      paths: orderedPaths,
      stats: {
        pathCount,
        pointCount,
        sourcePointCount,
        skippedPaths,
        inkMm,
        travelMm,
        simplifyMm,
        scale,
        bounds: pathCount ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY } : null,
        layers: layerStats,
      },
      warnings,
    };
  }

  function xml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
    })[character]);
  }

  function safeId(value) {
    const id = String(value).replace(/[^A-Za-z0-9_.:-]+/g, '-').replace(/^[^A-Za-z_]+/, 'layer-$&');
    return id || 'layer';
  }

  function number(value, precision) {
    const text = value.toFixed(precision).replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1');
    return text === '-0' ? '0' : text;
  }

  function pathData(points, precision) {
    return 'M' + points.map(point => `${number(point[0], precision)} ${number(point[1], precision)}`).join('L');
  }

  function toSvg(compiled, options = {}) {
    if (!compiled || compiled.kind !== 'creative-lab-plotter-document') throw new Error('Compile a plot document before exporting SVG');
    const precision = options.precision ?? 3;
    if (!Number.isInteger(precision) || precision < 0 || precision > 6) throw new Error('SVG precision must be an integer from 0 to 6');
    const width = number(compiled.page.widthMm, precision), height = number(compiled.page.heightMm, precision);
    const aria = options.ariaLabel ? ` role="img" aria-label="${xml(options.ariaLabel)}"` : '';
    const groups = compiled.layers.map(layer => {
      const paths = layer.paths.map(path => `<path d="${pathData(path.points, precision)}"/>`).join('');
      return `<g id="${xml(safeId(layer.id))}" inkscape:groupmode="layer" inkscape:label="${xml(layer.name)}" data-plotter-pen="${layer.pen}" fill="none" stroke="${xml(layer.color)}" stroke-width="${number(layer.strokeWidthMm, precision)}" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`;
    }).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}"${aria}>`
      + groups + (options.afterLayersSvg || '') + '</svg>';
  }

  function toHpgl(compiled) {
    if (!compiled || compiled.kind !== 'creative-lab-plotter-document') throw new Error('Compile a plot document before exporting HPGL');
    const output = ['IN;'];
    let activePen = null;
    const coordinate = (point) => {
      const x = Math.round(Math.max(0, Math.min(compiled.page.widthMm, point[0])) * HPGL_UNITS_PER_MM);
      const y = Math.round(Math.max(0, Math.min(compiled.page.heightMm, compiled.page.heightMm - point[1])) * HPGL_UNITS_PER_MM);
      return `${x},${y}`;
    };
    for (const layer of compiled.layers) {
      if (!layer.paths.length) continue;
      if (activePen !== layer.pen) {
        output.push(`SP${layer.pen};`);
        activePen = layer.pen;
      }
      for (const path of layer.paths) {
        output.push(`PU${coordinate(path.points[0])};`);
        output.push(`PD${path.points.slice(1).map(coordinate).join(',')};`);
        output.push('PU;');
      }
    }
    if (!activePen) output.push('PU;');
    return output.join('\n') + '\n';
  }

  return Object.freeze({
    MM_PER_POINT,
    HPGL_UNITS_PER_MM,
    LIMITS,
    compile,
    simplifyPolyline,
    polylineLength,
    toSvg,
    toHpgl,
  });
});

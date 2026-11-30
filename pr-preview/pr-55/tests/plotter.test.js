const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {
  MM_PER_POINT,
  compile,
  polylineLength,
  simplifyPolyline,
  toHpgl,
  toSvg,
} = require('../shared/plotter.js');
const PlotterPipeline = require('../shared/plotter.js');

test('normalises typographic points to millimetres without changing input', () => {
  const document = {
    units: 'pt',
    width: 72,
    height: 144,
    layers: [{ id: 'ink', name: 'Black ink', color: '#000000' }],
    paths: [{ layer: 'ink', points: [[0, 0], [72, 144]] }],
  };
  const original = JSON.stringify(document);
  const plot = compile(document);

  assert.equal(MM_PER_POINT, 25.4 / 72);
  assert.equal(plot.page.widthMm, 25.4);
  assert.equal(plot.page.heightMm, 50.8);
  assert.deepEqual(plot.paths[0].points, [[0, 0], [25.4, 50.8]]);
  assert.equal(JSON.stringify(document), original);
});

test('scales and translates in physical millimetres before validating', () => {
  const plot = compile({
    widthMm: 40,
    heightMm: 40,
    layers: [{ id: 'ink' }],
    paths: [{ layer: 'ink', points: [[10, 10], [30, 30]] }],
  }, { scale: .5, offsetX: 2, offsetY: -2 });

  assert.deepEqual(plot.paths[0].points, [[17, 13], [27, 23]]);
  assert.equal(plot.stats.scale, .5);
  assert.deepEqual(plot.stats.bounds, { x: 17, y: 13, width: 10, height: 10 });
});

test('simplifies deterministically and reports ink, points, and pen-up travel', () => {
  const document = {
    widthMm: 20,
    heightMm: 20,
    layers: [{ id: 'ink' }],
    paths: [
      { layer: 'ink', points: [[0, 10], [5, 10.01], [10, 10]] },
      { layer: 'ink', points: [[15, 10], [15, 12]] },
    ],
  };
  const first = compile(document, { simplifyMm: .02 });
  const second = compile(document, { simplifyMm: .02 });

  assert.deepEqual(first.paths[0].points, [[0, 10], [10, 10]]);
  assert.deepEqual(first.paths[1].points, [[15, 10], [15, 12]]);
  assert.equal(first.stats.pathCount, 2);
  assert.equal(first.stats.sourcePointCount, 5);
  assert.equal(first.stats.pointCount, 4);
  assert.equal(first.stats.inkMm, 12);
  assert.equal(first.stats.travelMm, 5);
  assert.equal(JSON.stringify(first), JSON.stringify(second));
});

test('preserves declared layer and intra-layer path order', () => {
  const plot = compile({
    widthMm: 10,
    heightMm: 10,
    layers: [
      { id: 'cars', name: '1 cars', color: '#111111', pen: 2 },
      { id: 'traces', name: '2 traces', color: '#ff3300', pen: 4 },
    ],
    paths: [
      { layer: 'traces', points: [[1, 1], [2, 1]] },
      { layer: 'cars', points: [[1, 2], [2, 2]] },
      { layer: 'traces', points: [[1, 3], [2, 3]] },
      { layer: 'cars', points: [[1, 4], [2, 4]] },
    ],
  });

  assert.deepEqual(plot.paths.map(path => path.sourceIndex), [1, 3, 0, 2]);
  assert.deepEqual(plot.layers.map(layer => layer.id), ['cars', 'traces']);
  const svg = toSvg(plot);
  assert.ok(svg.indexOf('inkscape:label="1 cars"') < svg.indexOf('inkscape:label="2 traces"'));
  assert.match(svg, /data-plotter-pen="2"/);
  assert.match(svg, /stroke="#ff3300"/);
});

test('SVG output carries physical dimensions and preserved layer metadata', () => {
  const plot = compile({
    page: { width: 210, height: 297, units: 'mm' },
    layers: [{ id: 'blue', name: 'Blue & outline', color: '#0047ff', pen: 3, strokeWidthMm: .35 }],
    paths: [{ layer: 'blue', points: [[0, 0], [1.23456, 2.34567]] }],
  });
  const svg = toSvg(plot, { ariaLabel: 'A physical plot', afterLayersSvg: '<title>Preview only</title>' });

  assert.match(svg, /width="210mm" height="297mm" viewBox="0 0 210 297"/);
  assert.match(svg, /inkscape:label="Blue &amp; outline"/);
  assert.match(svg, /stroke-width="0.35"/);
  assert.match(svg, /M0 0L1.235 2.346/);
  assert.match(svg, /<title>Preview only<\/title><\/svg>$/);
});

test('HPGL flips Y, keeps pen order, and uses 40 units per millimetre', () => {
  const plot = compile({
    widthMm: 100,
    heightMm: 50,
    layers: [
      { id: 'one', pen: 1 },
      { id: 'two', pen: 2 },
    ],
    paths: [
      { layer: 'one', points: [[20, 10], [30, 10]] },
      { layer: 'two', points: [[0, 0], [10, 0]] },
    ],
  });

  assert.equal(toHpgl(plot),
    'IN;\nSP1;\nPU800,1600;\nPD1200,1600;\nPU;\nSP2;\nPU0,2000;\nPD400,2000;\nPU;\n');

  plot.layers[1].pen = 1;
  assert.doesNotMatch(toHpgl(plot), /SP2;/);
});

test('empty and near-empty drawings produce valid zero-stat exports', () => {
  const empty = compile({
    widthMm: 100,
    heightMm: 100,
    layers: [{ id: 'ink', pen: 1 }],
    paths: [[], [[12, 12]]].map(points => ({ layer: 'ink', points })),
  }, { maxPaths: 2 });

  assert.equal(empty.stats.pathCount, 0);
  assert.equal(empty.stats.pointCount, 0);
  assert.equal(empty.stats.inkMm, 0);
  assert.equal(empty.stats.travelMm, 0);
  assert.equal(empty.stats.bounds, null);
  assert.match(empty.warnings[0], /2 empty or one-point paths/);
  assert.match(toSvg(empty), /viewBox="0 0 100 100"/);
  assert.equal(toHpgl(empty), 'IN;\nPU;\n');
});

test('rejects out-of-bounds and malformed geometry clearly', () => {
  assert.throws(() => compile({
    widthMm: 10,
    heightMm: 10,
    paths: [{ points: [[0, 0], [10.1, 0]] }],
  }), /outside the 10 × 10 mm page/);

  assert.throws(() => compile({
    widthMm: 10,
    heightMm: 10,
    paths: [{ points: [[0, 0], [NaN, 1]] }],
  }), /must be a finite number/);

  assert.throws(() => compile({
    widthMm: 10,
    heightMm: 10,
    layers: [{ id: 'ink' }],
    paths: [{ layer: 'missing', points: [[0, 0], [1, 1]] }],
  }), /unknown layer "missing"/);
});

test('enforces path, point, page, and simplification limits', () => {
  const path = { layer: 'ink', points: [[0, 0], [1, 0]] };
  const drawing = { widthMm: 10, heightMm: 10, layers: [{ id: 'ink' }], paths: [path, path] };

  assert.throws(() => compile(drawing, { maxPaths: 1 }), /limit is 1/);
  assert.throws(() => compile({
    widthMm: 10,
    heightMm: 10,
    paths: [{ points: [[0, 0], [1, 0], [2, 0]] }],
  }, { maxPointsPerPath: 2 }), /limit is 2/);
  assert.throws(() => compile({
    widthMm: 10001,
    heightMm: 10,
    paths: [],
  }), /cannot exceed 10000 mm/);
  assert.throws(() => simplifyPolyline([[0, 0], [1, 1], [2, 0], [3, 0]], .1, 1), /complexity limit/);
});

test('length helper is unit-neutral and stable for repeated points', () => {
  assert.equal(polylineLength([[0, 0], [3, 4], [3, 4]]), 5);
});

test('Perfect Parking and calendar overlays use the shared export pipeline', () => {
  const context = vm.createContext({ PlotterPipeline });
  const source = fs.readFileSync(path.join(__dirname, '../parking/plot.js'), 'utf8');
  vm.runInContext(source + '\n;globalThis.__parking={build,compilePlot,svg};', context);
  const { build, compilePlot, svg } = context.__parking;
  const state = { layout: 'grid', paper: 'A3', pens: 2, ghosts: 10, count: 4, seed: 42 };
  const result = build(state);
  const compiled = compilePlot(result, state, { simplifyMm: .1 });
  const markup = svg(result, state, '<g id="calendar"><text>October</text></g>', { compiled });

  assert.match(markup, /width="297mm" height="420mm"/);
  assert.match(markup, /inkscape:label="1 cars"/);
  assert.match(markup, /<g id="labels"/);
  assert.match(markup, /<g id="calendar"><text>October<\/text><\/g><\/svg>$/);
  assert.ok(compiled.stats.pointCount < compiled.stats.sourcePointCount);
  assert.match(toHpgl(compiled), /^IN;\nSP1;/);
  assert.doesNotMatch(toHpgl(compiled), /October/);
  assert.equal(svg(build(state), state, '', { simplifyMm: .1 }), svg(result, state, '', { simplifyMm: .1 }));
});

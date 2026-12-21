'use strict';
require('./helpers/studio-exclusive.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { build } = require('../scripts/make-studio-anim.cjs');
const { StudioService } = require('../desktop/studio/service.cjs');
const { resolveWriteTarget } = require('../desktop/workspace.cjs');
const I = require('../desktop/studio/images.cjs');
const studio = require('../desktop/studio/map-studio.cjs');
const layout = require('../desktop/studio/mapLayout.cjs');

function compile(file, modules = {}) {
  const api = {};
  new Function('exports', 'require', build('lab/' + file + '.ts'))(api, (k) => modules[k]);
  return api;
}
const { generate, initial } = compile('maps/generate', { '../terrain': compile('terrain'), '../mapLayout': layout });
const { composePlan, layouts, repairRoute } = compile('maps/compose', {
  '../mapLayout': layout,
  '../mapBrush': compile('mapBrush'),
  './generate': { generate },
  '../UI': { tr: (_vi, en) => en },
});
const { unit, atlasCols, atlasRows, checkMap, routeFor, blocked, tileIndex } = layout;
const projection = require('../desktop/studio/mapProjection.cjs');
const stored = (map) => ({ ...map, version: 2, atlas: '0'.repeat(64), skins: {} });
test('Map Studio · shared format, repeatable layouts and paths for all genre, size, density and seed combinations', () => {
  assert.equal(
    fs.readFileSync(path.join(__dirname, '../desktop/studio/mapProjection.cjs'), 'utf8').replaceAll('\r\n', '\n'),
    build('lab/mapProjection.ts'),
  );
  assert.equal(
    fs.readFileSync(path.join(__dirname, '../desktop/studio/mapLayout.cjs'), 'utf8').replaceAll('\r\n', '\n'),
    build('lab/mapLayout.ts'),
  );
  for (const genre of layout.genres)
    for (const [cols, rows] of layouts)
      for (const seed of [1, 2, 3, 4, 57, 119, 551, 999])
        for (const density of [0, 55, 100]) {
          const settings = {
            ...initial,
            cols,
            rows,
            seed,
            density,
            genre,
            projection: layout.defaultProjection(genre),
          };
          const m = generate(settings);
          assert.deepEqual(m, generate(settings));
          assert.deepEqual(checkMap(stored(m)), stored(m));
          const path = routeFor(m),
            start = m.objects.indexOf(4),
            end = m.objects.indexOf(5);
          assert.ok(!blocked(m, start) && !blocked(m, end));
          if (layout.sideScroller(genre)) {
            assert.deepEqual(path, []);
            assert.ok(blocked(m, start + cols) && blocked(m, end + cols));
            continue;
          }
          assert.equal(path[0], start, JSON.stringify(settings));
          assert.equal(path.at(-1), end);
          for (const [i, cell] of path.entries()) {
            assert.ok(!blocked(m, cell));
            if (i)
              assert.equal(
                Math.abs((cell % cols) - (path[i - 1] % cols)) +
                  Math.abs(Math.floor(cell / cols) - Math.floor(path[i - 1] / cols)),
                1,
              );
            if (['defense', 'circuit'].includes(genre)) assert.ok([3, 5].includes(m.terrain[cell]));
          }
          if (genre === 'circuit') {
            assert.ok(path.length > cols);
            m.objects.forEach((v, i) => {
              if (v === 9 && m.terrain[i] === 3) assert.ok(path.includes(i));
            });
          }
        }
});
test('Map Studio · all diamond centers map to the original cell, outside misses and walking respects solid props', () => {
  for (const [cols, rows] of layouts) {
    const grid = { cols, rows };
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const [u, v] = projection.projectPoint(grid, x + 0.5, y + 0.5);
        assert.equal(projection.isoCell(grid, u, v), y * cols + x);
      }
    assert.equal(projection.isoCell(grid, 0, 0), -1);
  }
  const { move, spawn } = compile('maps/walk', { '../mapLayout': layout });
  const map = generate(initial);
  map.objects.fill(0);
  map.terrain.fill(0);
  map.objects[0] = 4;
  map.objects[7] = 5;
  map.objects[3] = layout.props.indexOf('crate');
  const player = spawn(map);
  move(map, player, 7, 0);
  assert.equal(Math.floor(player.x), 2);
  move(map, player, -8, 0);
  assert.equal(Math.floor(player.x), 0);
  move(map, player, 0, 1);
  move(map, player, 6, 0);
  assert.equal(Math.floor(player.x), 6);
});
test('Map Studio · solid props in each object pack have fixed 3D parts and block the same cell with custom artwork', () => {
  const { obstacle } = compile('maps/obstacles');
  const { move, spawn } = compile('maps/walk', { '../mapLayout': layout });
  const map = generate(initial);
  map.objects.fill(0);
  map.terrain.fill(0);
  map.objects[0] = 4;
  map.objects[7] = 5;
  for (const prop of layout.objectPacks.flat()) {
    if (prop === 'start' || prop === 'exit') continue;
    const solid = layout.solidProps.includes(prop);
    const parts = [];
    const drawn = obstacle(prop, Array(11).fill('#abcdef'), 3.5, 0, 0.5, (...args) => parts.push(args));
    assert.equal(drawn, solid, prop);
    assert.equal(parts.length > 0, solid, prop);
    for (const [, color, x, y, z, w, h, d, tilt = 0] of parts) {
      assert.match(color, /^#[0-9a-f]{6}$/i);
      assert.ok(x >= 3 && x <= 4 && y >= 0 && z >= 0 && z <= 1, prop);
      assert.ok(w > 0 && h > 0 && d > 0 && Number.isFinite(tilt), prop);
    }
    map.objects[3] = layout.props.indexOf(prop);
    for (const skins of [{}, { [prop]: 'import.png' }]) {
      const scene = { ...map, skins },
        player = spawn(scene);
      assert.equal(blocked(scene, 3), solid, prop);
      move(scene, player, 4, 0);
      assert.equal(Math.floor(player.x), solid ? 2 : 4, prop);
    }
  }
});
test('Map Studio · AI uses extended tile IDs, projection and sample assignments', () => {
  const base = { map: generate(initial), name: 'Silo', skins: {} };
  const proposal = {
    genre: 'farm',
    projection: 'iso',
    theme: 'harvest',
    paint: [{ shape: 'dot', tile: 'pumpkin', x: 0, y: 0 }],
    bindings: [{ tile: 'windmill', sample: 1 }],
  };
  const { scene } = composePlan(JSON.stringify(proposal), base, 'new', [{ name: 'Mill' }]);
  assert.equal(scene.map.objects[0], 11);
  assert.equal(scene.map.projection, 'iso');
  assert.equal(scene.skins.windmill.name, 'Mill');
  assert.throws(() => composePlan(JSON.stringify({ ...proposal, projection: 'other' }), base, 'new', [{}]));
});
test('Map Studio · AI paints a copy, can move a marker and bind a sample, rejects malformed proposals', () => {
  const base = { map: generate(initial), name: 'Brook', skins: {} },
    before = structuredClone(base);
  const sample = { name: 'Oak' };
  const compose = (plan, mode = 'edit') => composePlan(JSON.stringify(plan), base, mode, [sample]).scene;
  const dot = { shape: 'dot', tile: 'start', x: 0, y: 0 };
  const binding = { tile: 'tree', sample: 1 };
  const next = compose({
    name: 'Do not rename',
    genre: 'town',
    paint: [dot, { shape: 'line', tile: 'road', x: 0, y: 0, x2: 4, y2: 0 }],
    bindings: [binding],
  });
  assert.equal(next.name, base.name);
  assert.equal(next.map.genre, base.map.genre);
  assert.equal(next.skins.tree, sample);
  assert.equal(next.map.objects[0], 4);
  assert.equal(next.map.objects.lastIndexOf(4), 0);
  assert.deepEqual(next.map.terrain.slice(0, 5), [3, 3, 3, 3, 3]);
  for (const bad of [
    {},
    { paint: [] },
    { paint: [null] },
    { paint: Array(161).fill(dot) },
    { paint: [{ ...dot, x: 36 }] },
    { paint: [{ ...dot, y: 1.5 }] },
    { paint: [{ ...dot, tile: 'script' }] },
    { paint: [{ ...dot, shape: 'line', x2: 1, y2: 1 }] },
    { paint: [dot], bindings: [binding, binding] },
    { paint: [dot], bindings: [{ ...binding, sample: 2 }] },
  ])
    assert.throws(() => compose(bad), /Invalid AI/);
  assert.throws(() => compose({ paint: [dot], seed: 0 }, 'new'));
  assert.throws(() => compose({ paint: [] }, 'new'));
  assert.deepEqual(base, before);
  for (const patch of [
    { terrain: [] },
    { objects: new Array(initial.cols * initial.rows).fill(0) },
    { atlas: '../atlas' },
    { cols: 8000 },
    { version: 3 },
    { projection: 'invalid' },
  ])
    assert.throws(() => checkMap({ ...stored(base.map), ...patch }));
});

test('Map Studio · art direction, protected settings and landmarks respect geometry and undo boundaries', () => {
  const base = { map: generate(initial), name: 'Valley', skins: {} },
    before = structuredClone(base);
  const preview = (plan, mode = 'restyle', locks = []) =>
    composePlan(JSON.stringify({ paint: [], ...plan }), base, mode, [], locks).scene.map;
  const look = preview(
    { style: 'ink', light: 'moon', theme: 'steel', genre: 'city', projection: 'oblique' },
    'restyle',
    ['theme'],
  );
  assert.deepEqual(look, { ...base.map, style: 'ink', light: 'moon', projection: 'oblique' });
  const landmarks = [
    { tile: 'torch', near: 'midway', count: 3 },
    { tile: 'tower', near: 'exit' },
  ];
  const edit = preview({ landmarks }, 'edit');
  assert.deepEqual(edit, preview({ landmarks }, 'edit'));
  assert.equal(edit.objects.filter((v) => v === layout.props.indexOf('torch')).length, 3);
  assert.ok(routeFor(edit).length);
  const airborne = preview({ genre: 'skyway', landmarks: [{ tile: 'torch', near: 'midway', count: 2 }] }, 'new');
  const torches = airborne.objects.flatMap((v, i) => (v === layout.props.indexOf('torch') ? [i] : []));
  assert.equal(torches.length, 2);
  assert.ok(torches.every((i) => [1, 5].includes(airborne.terrain[i + airborne.cols])));
  for (const invalid of [
    { style: 'other' },
    { light: 'other' },
    { landmarks },
    { paint: [{ shape: 'dot', tile: 'water', x: 0, y: 1 }] },
  ])
    assert.throws(() => preview(invalid), /Invalid AI/);
  assert.throws(() => preview({ landmarks: [{ tile: 'rock', near: 'west', count: 6 }] }, 'edit'));
  for (const genre of ['defense', 'adventure', 'circuit', 'runner']) {
    const map = generate({ ...initial, genre });
    const start = map.objects.indexOf(4);
    map.terrain[start] = 2;
    const fixed = repairRoute(map);
    assert.equal(map.terrain[start], 2);
    assert.ok(fixed && !layout.badMarkers(fixed));
    if (genre !== 'runner') assert.ok(routeFor(fixed).length);
  }
  assert.deepEqual(base, before);
});

function setup(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-maps-')),
    root = path.join(base, 'root');
  fs.mkdirSync(path.join(root, 'web'), { recursive: true });
  fs.writeFileSync(path.join(root, 'project.godot'), '[application]');
  fs.writeFileSync(path.join(root, 'web', 'package.json'), '{"dependencies":{"phaser":"3"}}');
  const svc = new StudioService({
    dir: path.join(base, 'studio'),
    getRoot: () => root,
    writeTarget: (r, f) => resolveWriteTarget(r, f, { image: true }).dest,
    worker: { available: () => false, kill() {} },
    thumbMs: 1e7,
  });
  t.after(async () => {
    svc.closeAll();
    await fs.promises.rm(base, { recursive: true, force: true, maxRetries: 12, retryDelay: 150 });
  });
  const options = {
    name: 'Pine',
    map: generate({ ...initial, genre: 'defense' }),
    skins: { tree: 'Fir' },
    atlas: I.encodePng(I.create(unit * atlasCols, unit * atlasRows, [2, 9, 20, 255])),
  };
  return { svc, g: svc.games, options };
}
test('Map Studio · open an earlier 18-row asset and upgrade on save without losing grid or skin', async (t) => {
  const { g, svc, options } = setup(t);
  // The original image cels predate the lighting pass as well as the new atlas.
  options.map.style = 'pixel';
  const { ticket } = await g.inspect();
  const { id } = studio.save(g, ticket, options);
  const old = svc.session(id).doc;
  old.mapStudio.version = 1;
  delete old.mapStudio.projection;
  old.mapStudio.atlas = svc.io.put(I.create(unit * 8, unit * 18, [2, 9, 20, 255]));
  const legacy = svc.store.unpack(svc.store.pack(old));
  svc._adopt(legacy);
  g.save(ticket, g.scan.profile, legacy.id);
  const loaded = studio.open(g, ticket, legacy.id);
  assert.equal(loaded.map.projection, 'top');
  const files = studio.pack(svc, legacy, 'old');
  assert.equal(JSON.parse(files.find((f) => f.name.endsWith('.tmj')).data).tilesets[0].imageheight, unit * 18);
  studio.save(g, ticket, { ...options, id: legacy.id, map: loaded.map, revision: loaded.revision });
  const next = studio.open(g, ticket, legacy.id).map;
  assert.equal(next.version, 2);
  assert.deepEqual(next.terrain, loaded.map.terrain);
  assert.equal(next.skins.tree, 'Fir');
});
test('Map Studio · previous 22-row maps retain old IDs, lighting skips custom tiles, oblique images use the projected bounds', async (t) => {
  const { g, svc, options } = setup(t);
  const { ticket } = await g.inspect();
  const old = stored(generate(initial));
  delete old.style;
  delete old.light;
  assert.deepEqual(checkMap(old), old);
  assert.equal(layout.rowsForVersion(old.version, old.style), 22);
  for (const i of old.terrain.keys()) {
    assert.ok(tileIndex(old, i, 'terrain') < 128);
    assert.ok(tileIndex(old, i, 'objects') < 176);
  }
  const map = (options.map = generate({
    ...initial,
    genre: 'citadel',
    projection: 'oblique',
    style: 'facets',
    light: 'sunset',
  }));
  const image = projection.lighting(map, { [layout.ground[map.terrain[0]]]: 'custom' });
  assert.equal(image.data[3], 0);
  assert.ok(image.data.some((v, i) => i % 4 === 3 && v));
  const { id } = studio.save(g, ticket, options);
  const result = studio.open(g, ticket, id);
  assert.equal(result.map.light, 'sunset');
  assert.equal(result.map.style, 'facets');
  const files = studio.pack(svc, svc.session(id).doc, 'keep');
  const read = (name) => files.find((f) => f.name === name).data;
  const metadata = JSON.parse(read('keep.map.json'));
  assert.equal(metadata.oblique.image, 'keep.oblique.png');
  const picture = I.decodePng(read(metadata.oblique.image));
  assert.deepEqual({ width: picture.w, height: picture.h }, projection.obliqueBounds(map));
  for (let i = 0; i < map.terrain.length; i++) {
    const [x, y] = projection.obliquePoint(map, (i % map.cols) + 0.5, Math.floor(i / map.cols) + 0.5);
    assert.equal(projection.obliqueCell(map, x, y), i);
  }
  assert.equal(projection.obliqueCell(map, 0, 0), -1);
  for (const patch of [{ style: 'wrong' }, { light: 'wrong' }])
    assert.throws(() => checkMap({ ...result.map, ...patch }));
});
test('Map Studio · side view exports a repeatable sky image and Tiled layer unless custom art overrides it', async (t) => {
  const { g, svc, options } = setup(t);
  const { ticket } = await g.inspect();
  options.map = generate({ ...initial, genre: 'runner', theme: 'neon', projection: 'side' });
  for (const skin of [false, true]) {
    if (skin) options.skins.ground = 'sky';
    const { id } = studio.save(g, ticket, options),
      doc = svc.session(id).doc;
    const files = studio.pack(svc, doc, 'run'),
      layers = JSON.parse(files.find((f) => f.name.endsWith('.tmj')).data).layers;
    assert.equal(layers[0].type, skin ? 'tilelayer' : 'imagelayer');
    const background = files.find((f) => f.name === 'run.sky.png');
    assert.equal(!!background, !skin);
    if (background) assert.deepEqual(I.decodePng(background.data).data, projection.horizon(options.map).data);
    const { revision } = studio.open(g, ticket, id);
    assert.doesNotThrow(() => studio.save(g, ticket, { ...options, revision, id }));
  }
});
test('Map Studio · game-scoped assets, fresh library transfer and semantic export', async (t) => {
  const { g, svc, options } = setup(t);
  const { ticket } = await g.inspect(null, '');
  const saved = studio.save(g, ticket, options);
  const doc = svc.session(saved.id).doc;
  const pack = svc.store.pack(doc);
  const other = setup(t);
  const copy = other.svc.store.unpack(pack);
  assert.deepEqual(copy.mapStudio, doc.mapStudio);
  assert.notEqual(copy.id, doc.id);
  assert.deepEqual(other.svc.store.getBlob(copy.mapStudio.atlas), options.atlas);
  const files = studio.pack(svc, doc, 'pine');
  const data = JSON.parse(files.find((f) => f.name === 'pine.map.json').data);
  const tiled = JSON.parse(files.find((f) => f.name === 'pine.tmj').data);
  const m = options.map;
  assert.deepEqual(
    data.route.map((p) => p.y * m.cols + p.x),
    routeFor(m),
  );
  assert.deepEqual(
    data.collision,
    m.terrain.map((_, i) => Number(blocked(m, i))),
  );
  for (const [n, layer] of ['terrain', 'objects'].entries())
    assert.deepEqual(
      tiled.layers[n].data,
      m.terrain.map((_, i) => tileIndex(m, i, layer) + 1),
    );
  assert.equal(tiled.tilesets[0].image, 'pine.tiles.png');
  const second = await g.inspect(null, 'web');
  assert.throws(() => studio.open(g, ticket, saved.id));
  assert.equal(studio.open(g, second.ticket, saved.id).linked, false);
  assert.throws(() => studio.save(g, second.ticket, { ...options, ...saved }));
  await assert.rejects(studio.image(g, second.ticket, { file: '../set.png' }));
});
test('Map Studio · reject stale saves, preserve hand-drawn pixels and stop export for a broken path', async (t) => {
  const { g, svc, options } = setup(t);
  const { ticket } = await g.inspect();
  const saved = studio.save(g, ticket, options);
  const changed = studio.save(g, ticket, { ...options, ...saved, name: 'River' });
  assert.throws(() => studio.save(g, ticket, { ...options, ...saved }));
  svc.apply(changed.id, [
    { op: 'draw', layer: 'lop-1', frame: 'f1', shapes: [{ shape: 'rect', x: 1, y: 1, w: 3, h: 2, fill: '#ffeecc' }] },
  ]);
  const hand = svc.session(saved.id).doc;
  const fresh = studio.open(g, ticket, saved.id);
  assert.throws(() => studio.save(g, ticket, { ...options, id: saved.id, revision: fresh.revision }), /chỉnh tay/);
  assert.equal(svc.session(saved.id).doc, hand);
  options.map.terrain[options.map.objects.indexOf(4)] = 1;
  const broken = studio.save(g, ticket, options);
  const report = await g.test(ticket, broken.id);
  assert.equal(report.files.length, 0);
  assert.ok(report.issues.some((i) => i.code === 'map_route' && i.level === 'error'));
});
test('Map Studio · sends grid for edits only, cancels or rejects stale AI output', async (t) => {
  const { g, options } = setup(t);
  const { ticket } = await g.inspect();
  const ctrl = new AbortController();
  const input = { map: options.map, text: 'Forest', mode: 'new', preview: options.atlas, samples: [] };
  let prompt;
  const agent = {
    ask: async (_brain, msg, images) => {
      prompt = msg;
      assert.equal(images.length, 1);
      return '{}';
    },
  };
  const ask = () => studio.plan(g, ticket, agent, {}, input, ctrl.signal);
  await ask();
  assert.doesNotMatch(prompt, /"terrain":\[/);
  input.mode = 'edit';
  await ask();
  assert.match(prompt, /"terrain":\[/);
  agent.ask = async () => {
    await g.inspect(null, 'web');
    return '{}';
  };
  await assert.rejects(ask());
  const next = g.ticket;
  agent.ask = async () => {
    ctrl.abort();
    return '{}';
  };
  await assert.rejects(studio.plan(g, next, agent, {}, input, ctrl.signal), { name: 'AbortError' });
});

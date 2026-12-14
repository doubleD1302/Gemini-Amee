'use strict';
require('./helpers/studio-exclusive.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { StudioService } = require('../desktop/studio/service.cjs');
const { resolveWriteTarget } = require('../desktop/workspace.cjs');
const I = require('../desktop/studio/images.cjs');
const { capturePose } = require('../desktop/studio/poses.cjs');
const { StudioTools } = require('../desktop/studio/tools.cjs');
const Kit = require('../desktop/studio/game-kit.cjs');
const {
  preset,
  kinds,
  recipes,
  level,
  route,
  startLevel,
  play,
  checkLevel,
  validateKit,
} = require('../desktop/studio/gameplay.cjs');
test('Game Kit · renderer parity, generated art and gameplay schema', (t) => {
  const { build } = require('../scripts/make-studio-anim.cjs');
  for (const file of ['gameplay', 'kitArt'])
    assert.equal(
      fs.readFileSync(path.join(__dirname, '../desktop/studio/' + file + '.cjs'), 'utf8').replaceAll('\r\n', '\n'),
      build('lab/' + file + '.ts'),
    );
  const { art } = require('../desktop/studio/kitArt.cjs');
  for (const kind of kinds)
    for (const [variant] of recipes[kind].variants.entries()) {
      const k = { ...preset(kind), variant };
      assert.deepEqual(validateKit(k), k);
      const frames = Array.from({ length: recipes[kind].frames }, (_, i) => art(k, i));
      assert.ok(
        frames.every((f) => I.opaqueBox(f)),
        kind,
      );
      if (frames.length > 1)
        assert.ok(
          frames.some((f) => !Buffer.from(f.data).equals(Buffer.from(frames[0].data))),
          kind,
        );
    }
  assert.throws(() => validateKit({ ...preset('map'), cells: [] }));
  assert.throws(() => validateKit({ ...preset('map'), links: { hero: '../secret' } }));
  assert.throws(() => validateKit({ ...preset('sound'), stats: { duration: 1e8 } }));
});
test('Game Kit · brush layout, navigation, quest, inventory, spell cost, cooldown and victory', () => {
  for (let i = 1; i < 100; i++) assert.ok(route(level(i)).path.length);
  const map = preset('map'),
    team = { quest: preset('quest'), skill: preset('skill') };
  let run = startLevel(map, team);
  for (let i = 0; i < 5; i++) run = play(run, team, 1);
  assert.equal(run.counts[0], 1);
  assert.equal(run.bonus, 8);
  run = play(run, team, 'cast');
  assert.equal(run.counts[2], 1);
  assert.equal(run.mana, 48);
  assert.equal(play(run, team, 'cast').message, 'cooldown');
  for (let i = 0; i < 3; i++) run = play(run, team, 1);
  for (let i = 0; i < 3; i++) run = play(run, team, -20);
  assert.ok(run.done);
  assert.equal(run.gold, 20);
  for (let i = 0; i < 4; i++) run = play(run, team, -20);
  for (let i = 0; i < 7; i++) run = play(run, team, 1);
  assert.equal(run.won, true);
  map.cells = map.cells.map((t) => (t === 0 ? 1 : t));
  assert.ok(checkLevel(map, team).includes('blocked'));
  assert.ok(checkLevel(map, team).includes('goal'));
});
test('Game Kit · agent tunes a draft, preserves artwork, rejects partial scopes and invalid settings', async (t) => {
  const { svc, g } = setup(t);
  const s = await g.inspect(),
    id = Kit.saveKit(g, s.ticket, { kit: preset('skill') });
  const tune = { op: 'tune_kit', stats: { cost: 8, cooldown: 3 } };
  svc.beginDraft(id, { by: 'agent', scope: { layers: ['lop-1'] } });
  assert.throws(() => svc.applyDraft(id, [tune]), /scope/);
  svc.finishDraft(id);
  if (svc.session(id).draft) svc.discardDraft(id);
  svc.beginDraft(id, { by: 'agent' });
  const tools = new StudioTools(svc);
  const result = await tools.call('apply_ops', { ops: [tune] }, { id });
  assert.equal(JSON.parse(result.text).ok, true);
  const draft = svc.docOf(id, 'draft');
  assert.equal(draft.kit.stats.cooldown, 3);
  assert.equal(svc.session(id).doc.kit.stats.cooldown, 2);
  assert.deepEqual(draft.frames, svc.session(id).doc.frames);
  assert.throws(() => svc.applyDraft(id, [{ ...tune, stats: { cost: -1 } }]));
  svc.finishDraft(id);
  svc.keepDraft(id);
  svc.apply(id, [
    { op: 'draw', layer: 'lop-1', frame: 'f1', shapes: [{ shape: 'rect', x: 0, y: 0, w: 2, h: 2, fill: '#ffffff' }] },
  ]);
  const edited = structuredClone((await g.inspect(id)).kits[0]);
  const current = svc.session(id).doc;
  edited.kit.color = '#345678';
  assert.throws(() => Kit.saveKit(g, g.ticket, edited), /chỉnh tay/);
  assert.equal(svc.session(id).doc, current);
});
test('Game Kit · html includes only embedded game resources and escapes user dialogue', async (t) => {
  const { g } = setup(t);
  const s = await g.inspect();
  const npc = Kit.saveKit(g, s.ticket, { kit: { ...preset('npc'), text: '</script><h1>Moon & Sun</h1>' } });
  const id = Kit.saveKit(g, s.ticket, { kit: { ...preset('map'), links: { npc } } });
  const report = await g.test(s.ticket, id),
    html = Kit.playable(g.tested(s.ticket, id, report.receipt));
  assert.equal(html.match(/<\/script>/g).length, 1);
  assert.equal(html.includes('<h1>Moon'), false);
  assert.match(html, /data:image\/png;base64/);
  assert.doesNotMatch(html, /https?:\/\//);
});
test('Game Kit · full linked set, edits survive loading, level bundle, WAV, stale dependencies and undo', async (t) => {
  const { svc, g, root } = setup(t);
  let s = await g.inspect(null, 'platform');
  const id = Kit.saveKit(g, s.ticket, { kit: preset('map'), starter: true, name: 'Meadow' });
  svc.closeAll();
  s = await g.inspect(id);
  assert.equal(s.kits.length, kinds.length);
  const skill = s.kits.find((a) => a.kit.kind === 'skill'),
    map = svc.session(id).doc;
  assert.equal(map.kit.links.skill, skill.id);
  assert.ok(svc.session(skill.id).doc.frames.some((f) => f.event === 'cast'));
  const before = await g.test(s.ticket, id);
  assert.equal(before.issues.filter((i) => i.level === 'error').length, 0, JSON.stringify(before.issues));
  const changed = structuredClone(skill);
  changed.kit.stats.power = 49;
  changed.kit.color = '#ff2255';
  Kit.saveKit(g, s.ticket, changed);
  assert.throws(() => Kit.saveKit(g, s.ticket, changed));
  await assert.rejects(g.export(s.ticket, id, before.receipt, true));
  svc.undo(skill.id);
  assert.equal(svc.session(skill.id).doc.kit.stats.power, 30);
  svc.redo(skill.id);
  const report = await g.test(s.ticket, id);
  const out = await g.export(s.ticket, id, report.receipt, false);
  const folder = path.join(root, s.folder);
  const pack = JSON.parse(fs.readFileSync(path.join(folder, 'meadow.level.json')));
  assert.equal(pack.assets.skill.kit.stats.power, 49);
  assert.equal(pack.assets.skill.frames.length, 12);
  assert.equal(pack.map.cells.length, 240);
  const wav = fs.readFileSync(path.join(folder, pack.assets.sound.sound));
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(40), wav.length - 44);
  svc.undoExport(out.token);
  assert.equal(fs.readdirSync(folder).length, 0);
  g.save(s.ticket, s.profile, skill.id, false);
  const broken = await g.test(s.ticket, id);
  assert.ok(broken.issues.some((i) => i.code === 'kit_link'));
  assert.equal(broken.files.length, 0);
  const other = await g.inspect(null, 'beta');
  assert.equal(other.kits.length, 0);
  assert.throws(() => Kit.saveKit(g, other.ticket, { kit: map.kit }));
});
function setup(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'game-studio-')),
    root = path.join(base, 'games');
  function put(file, content) {
    const dest = path.join(root, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content);
    return dest;
  }
  put('alpha/project.godot', '[display]\nwindow/size/viewport_width=960\nwindow/size/viewport_height=540');
  put('beta/ProjectSettings/ProjectVersion.txt', '');
  put('platform/package.json', '{"dependencies":{"phaser":"3"}}');
  put('demo/test.uproject', '{}');
  const worker = { available: () => false, kill() {} };
  const svc = new StudioService({
    dir: path.join(base, 'studio'),
    worker,
    thumbMs: 1e7,
    getRoot: () => root,
    writeTarget: (r, f) => resolveWriteTarget(r, f, { image: true }).dest,
  });
  t.after(async () => {
    svc.closeAll();
    await fs.promises.rm(base, { recursive: true, force: true, maxRetries: 12, retryDelay: 150 });
  });
  return { base, svc, root, g: svc.games, put };
}
test('Games · detect nested roots, filter references and excluded paths, use actual PNG dimensions, palette and content', async (t) => {
  const { svc, g, put, root } = setup(t);
  const png = I.encodePng(I.create(32, 48, [60, 72, 255, 255]));
  put('.gitignore', 'alpha/cache/\n*.tmp.png\n');
  for (const p of ['hero', 'copy', 'cache/skip', 'secret', 'a.tmp', '.hidden', 'node_modules/toy'])
    put('alpha/' + p + '.png', png);
  put('beta/other.png', png);
  put('alpha/broken.png', 'x');
  put(
    'alpha/player.gd',
    'var a=load("res://hero.png")\nvar b=load("res://ghost.png")\nvar secret=load("res://secret.png")',
  );
  fs.symlinkSync(path.join(root, 'beta'), path.join(root, 'alpha', 'external'), 'junction');
  const s = await g.inspect();
  assert.deepEqual(
    s.games.map((g) => g.engine),
    ['Godot', 'Unity', 'Unreal', 'Phaser'],
  );
  assert.deepEqual(s.game.viewport, [960, 540]);
  assert.deepEqual(s.typical, [32, 48]);
  assert.deepEqual(s.inventory.map((r) => r.file).sort(), ['broken.png', 'copy.png', 'hero.png']);
  assert.equal(s.inventory.find((r) => r.file === 'hero.png').source, 'player.gd');
  assert.equal(s.inventory.filter((r) => r.duplicate).length, 1);
  assert.deepEqual(s.missing, [{ file: 'ghost.png', source: 'player.gd' }]);
  await assert.rejects(g.create(s.ticket, { file: '../beta/other.png', mode: 'import' }));
  const id = await g.create(s.ticket, { file: 'hero.png', mode: 'import' });
  const d = svc.snapshot(id).doc;
  assert.equal(d.w, 32);
  assert.equal(d.palette[0].toLowerCase(), '#3c48ff');
  assert.deepEqual(svc.io.get(d.frames[0].cels['lop-1']).data, I.decodePng(png).data);
  put('alpha/hero.png', I.encodePng(I.create(32, 48)));
  await assert.rejects(g.create(s.ticket, { file: 'hero.png', mode: 'blank' }));
  assert.deepEqual(
    (await g.inspect(null, 'beta')).inventory.map((r) => r.file),
    ['other.png'],
  );
});
test('Games · prioritize native projects, resolve web paths and keep references within a game', async (t) => {
  const { g, put } = setup(t);
  put('alpha/package.json', '{"dependencies":{"three":"*"}}');
  put(
    'platform/src/play.js',
    `load.image("hero", "assets/hero.png"); load("assets/missing.png"); load("../sound.flac")`,
  );
  put('platform/public/assets/hero.png', I.encodePng(I.create(24, 24)));
  put('platform/sound.flac', 'sound');
  const s = await g.inspect(null, 'platform');
  assert.equal(s.games.find((x) => x.dir === 'alpha').engine, 'Godot');
  assert.deepEqual(s.missing, [{ file: 'assets/missing.png', source: 'src/play.js' }]);
  assert.ok(s.inventory.every((a) => a.source === 'src/play.js'));
});
test('Games · persistent profiles and links, separate workspace and stale analysis guard', async (t) => {
  const { g, svc, base } = setup(t);
  const a = await g.inspect(),
    id = await g.create(a.ticket, { mode: 'model' });
  const limits = { side: 128, mib: 2, tris: 2400 };
  g.save(a.ticket, limits, id);
  assert.match(g.context(id), /Godot.*960x540.*128.*2400/);
  assert.doesNotMatch(g.context(id), /alpha|project\.godot/);
  const b = await g.inspect(id, 'beta');
  assert.equal(b.folder, 'beta/Assets/Amee');
  assert.equal(b.linked, false);
  assert.notEqual(b.profile.side, 128);
  assert.throws(() => g.save(a.ticket, limits, id));
  g.save(b.ticket, b.profile, id, false);
  assert.match(g.context(id), /Godot/);
  svc.closeAll();
  const again = await g.inspect(id);
  assert.deepEqual(again.profile, limits);
  assert.equal(again.assets[0].id, id);
  g.save(again.ticket, limits, id, false);
  assert.equal(g.context(id), '');
  svc.getRoot = () => base;
  await assert.rejects(g.create(again.ticket, { mode: 'scout' }));
  svc.getRoot = () => null;
  assert.equal(await g.inspect(), null);
});
test('Games · audit reports kept assets per game and agent checks the draft against the same limits', async (t) => {
  const { svc, g, root } = setup(t);
  const other = await g.inspect(null, 'beta');
  await g.create(other.ticket, { mode: 'scout' });
  const s = await g.inspect(null, 'alpha');
  const id = await g.create(s.ticket, { mode: 'scout' });
  const blank = await g.create(s.ticket, { mode: 'blank' });
  svc.close(blank);
  g.save(s.ticket, { ...s.profile, side: 128 }, id);
  const tools = new StudioTools(svc);
  svc.beginDraft(id, { by: 'Studio' });
  const report = async () => JSON.parse((await tools.call('check_asset', {}, { id })).text);
  const before = await report();
  assert.equal(before.game.sheet.w, 320);
  assert.ok(before.issues.some((i) => i.code === 'game_atlas' && i.level === 'error'));
  svc.applyDraft(id, [{ op: 'resize', mode: 'scale', w: 25, h: 25 }]);
  assert.equal((await report()).game.over, false);
  const rows = await g.audit(s.ticket);
  assert.equal(rows.length, 2);
  assert.ok(rows.find((r) => r.id === id && r.over && r.draft));
  assert.ok(rows.find((r) => r.id === blank && r.issues.length));
  assert.equal(svc.opened.has(blank), false);
  assert.equal(fs.existsSync(path.join(root, s.folder)), false);
});
test('Games · refuse redirected exports and changed game markers after validation', async (t) => {
  const { g, put, root } = setup(t);
  const s = await g.inspect();
  const id = await g.create(s.ticket, { mode: 'scout' });
  const r = await g.test(s.ticket, id);
  const assets = path.join(root, 'alpha', 'assets');
  fs.symlinkSync(path.join(root, 'beta'), assets, 'junction');
  await assert.rejects(g.export(s.ticket, id, r.receipt, true));
  assert.equal(fs.existsSync(path.join(root, 'beta', 'amee')), false);
  fs.unlinkSync(assets);
  put('alpha/project.godot', '[display]');
  await assert.rejects(g.export(s.ticket, id, r.receipt, true));
  assert.equal(fs.existsSync(assets), false);
});
test('Games · checked sprite bundle, draft reduction keeps rig, events, poses and hitboxes, export/undo guarded against races', async (t) => {
  const { g, svc, put } = setup(t);
  const { ticket } = await g.inspect();
  const id = await g.create(ticket, { mode: 'scout' }),
    before = svc.snapshot(id).doc;
  assert.equal(before.layers.filter((l) => l.joint).length, 8);
  assert.equal(before.frames.length, 17);
  g.save(ticket, { side: 128, mib: 1, tris: 2000 }, id);
  const report = await g.test(ticket, id);
  assert.equal(report.over, true);
  assert.ok(!report.issues.some((issue) => issue.code === 'jitter'));
  assert.equal(report.events, 2);
  await assert.rejects(g.export(ticket, id, report.receipt, true));
  const next = await g.optimize(ticket, id, report.receipt);
  assert.ok(next.sheet.bytes < report.sheet.bytes);
  assert.equal(next.sheet.over, false);
  assert.deepEqual(svc.snapshot(id).doc, before);
  await assert.rejects(g.optimize(ticket, id, report.receipt));
  svc.keepDraft(id);
  const after = svc.snapshot(id).doc;
  assert.deepEqual(
    after.frames.map((f) => [f.event, f.ms]),
    before.frames.map((f) => [f.event, f.ms]),
  );
  assert.deepEqual(after.tags, before.tags);
  assert.equal(after.poses.length, 2);
  assert.ok(after.frames[0].hitbox.w < before.frames[0].hitbox.w);
  assert.equal(capturePose(after, 'f1').length, 8);
  const file = put('alpha/assets/amee/scout.png', 'previous');
  const good = await g.test(ticket, id, true);
  assert.ok(!good.issues.some((issue) => issue.code === 'jitter'));
  assert.ok(good.files.some((f) => f.name.endsWith('.tscn')));
  const exe = require('../desktop/studio/godot.cjs').findGodot();
  if (exe) {
    const result = await g.godot(ticket, id, good.receipt, exe);
    assert.ok(result.ok, result.text);
  }
  assert.equal(good.files.find((f) => f.name === 'scout.png').replace, true);
  await assert.rejects(g.export(ticket, id, good.receipt, false));
  const out = await g.export(ticket, id, good.receipt, true);
  assert.equal(I.decodePng(fs.readFileSync(file)).w, next.sheet.w);
  svc.undoExport(out.token);
  assert.equal(fs.readFileSync(file, 'utf8'), 'previous');
  const prior = await g.test(ticket, id);
  fs.writeFileSync(file, 'edited elsewhere');
  await assert.rejects(g.export(ticket, id, prior.receipt, true));
  assert.equal(fs.readFileSync(file, 'utf8'), 'edited elsewhere');
  const latest = await g.test(ticket, id);
  svc.undo(id);
  await assert.rejects(g.export(ticket, id, latest.receipt, true));
  assert.deepEqual(svc.snapshot(id).doc, before);
});
const { BlenderWorker, findBlender } = require('../desktop/studio/blender.cjs');
test(
  'Games · Blender checks actual mesh before and after static model optimization',
  { skip: !findBlender() },
  async (t) => {
    const { g, svc } = setup(t);
    const worker = (svc.worker = new BlenderWorker({
      dir: path.join(svc.dir, 'blender'),
      blobs: path.join(svc.dir, 'blobs'),
    }));
    try {
      const s = await g.inspect(null, 'platform');
      const id = await g.create(s.ticket, { mode: 'model' });
      svc.apply(id, [{ op: 'add_part', id: 'orb', src: { kind: 'ico', detail: 3 }, t: [0, 0, 0.5] }]);
      g.save(s.ticket, { ...s.profile, tris: 100 }, id);
      const r = await g.test(s.ticket, id);
      assert.ok(r.tris > 100);
      assert.ok(r.canOptimize);
      const after = await g.optimize(s.ticket, id, r.receipt);
      assert.ok(after.tris > 0 && after.tris < r.tris);
      assert.equal(svc.snapshot(id).doc.parts[0].mods.length, 0);
      svc.keepDraft(id);
      const next = await g.test(s.ticket, id);
      assert.equal(next.tris, after.tris);
      assert.ok(next.tris <= 100);
      assert.ok(next.files.some((f) => f.name.endsWith('.glb')));
      const exe = require('../desktop/studio/godot.cjs').findGodot();
      if (exe) {
        const godot = await g.inspect(id, 'alpha');
        const preview = await g.test(godot.ticket, id);
        const result = await g.godot(godot.ticket, id, preview.receipt, exe);
        assert.ok(result.ok, result.text);
        assert.equal(result.result.tris, after.tris);
      }
    } finally {
      const child = worker.child;
      worker.kill();
      if (child && child.exitCode === null)
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 5000);
          child.once('exit', () => {
            clearTimeout(timer);
            resolve();
          });
        });
    }
  },
);
test('Games · skip destructive resizing on locked or sliced documents, preview Unity package without writes', async (t) => {
  const { g, svc, root } = setup(t);
  const s = await g.inspect(null, 'beta');
  const id = await g.create(s.ticket, { mode: 'scout' });
  const r = await g.test(s.ticket, id);
  assert.ok(r.files.some((f) => f.name.endsWith('.cs.txt')));
  assert.equal(fs.existsSync(path.join(root, s.folder)), false);
  g.save(s.ticket, { ...s.profile, side: 64 }, id);
  for (const op of [
    { op: 'lock_layer', layer: 'head', locked: true },
    { op: 'set_meta', grid: { w: 8, h: 8 } },
  ]) {
    svc.apply(id, [op]);
    const report = await g.test(s.ticket, id);
    assert.equal(report.canOptimize, false);
    await assert.rejects(g.optimize(s.ticket, id, report.receipt));
    svc.undo(id);
  }
});

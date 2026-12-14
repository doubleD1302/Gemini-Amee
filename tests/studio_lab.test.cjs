'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { StudioService } = require('../desktop/studio/service.cjs');
const M = require('../desktop/studio/imagedoc.cjs');
const { cutPose } = require('../desktop/studio/anim.cjs');
const { warp } = require('../desktop/studio/motion.cjs');
const { build } = require('../scripts/make-studio-anim.cjs');
function studio(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-lab-'));
  const svc = new StudioService({ dir, thumbMs: 1e7, worker: { available: () => false, kill() {} } });
  t.after(() => {
    svc.closeAll();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return svc;
}
function character(s) {
  const { id } = s.create({ kind: 'image', w: 48, h: 48, name: 'Rig test', type: 'sprite', style: 'pixel' });
  const parts = [
    ['child', 'Forearm L', 10, 20],
    ['body', 'Body', 22, 10],
    ['right', 'Arm R', 34, 10],
    ['arm', 'Upper Arm L', 10, 10],
  ];
  s.apply(
    id,
    parts.flatMap(([layer, name, x, y]) => [
      { op: 'add_layer', id: layer, name },
      { op: 'draw', frame: 'f1', layer, shapes: [{ shape: 'rect', x, y, w: 6, h: 10, fill: '#4271cd' }] },
    ]),
  );
  return id;
}
test('Pose Studio · shared sampler, mirror and isolate one key without changing neighbouring eased poses',t=>{
  assert.equal(fs.readFileSync(path.join(__dirname,'../desktop/studio/poses.cjs'),'utf8').replace(/\r\n/g,'\n'),build('lab/poses.ts'));
  const s=studio(t),id=character(s);
  const {capturePose}=require('../desktop/studio/poses.cjs');
  const pose=(doc,frame,layer)=>capturePose(doc,frame).find(k=>k.layer===layer);
  const d=s.apply(id,[
    {op:'auto_rig'},{op:'set_layer',layer:'arm',name:'Arm L'},
    ...[2,3,4,5,6].map(i=>({op:'add_frame',id:'f'+i,copy:'f1',ms:90})),
    {op:'key_pose',layer:'arm',frame:'f1',angle:50,dx:8,dy:2},
    {op:'key_pose',layer:'right',frame:'f1',angle:5,ease:'smooth'},
    {op:'key_pose',layer:'right',frame:'f6',angle:70},
    {op:'save_pose',frame:'f1',name:'Lift'},
  ]).doc;
  const op={op:'apply_pose',root:'right',pose:'Lift',frame:'f3',mirror:true};
  const mapped=s.apply(id,[op]).doc;
  assert.deepEqual(pose(mapped,'f3','right'),{layer:'right',angle:-50,dx:-8,dy:2});
  for(const f of d.frames)if(f.id!=='f3')assert.deepEqual(capturePose(mapped,f.id),capturePose(d,f.id));
  assert.deepEqual(s.undo(id).doc,d);
  assert.throws(()=>s.apply(id,[{op:'save_pose',frame:'f1',name:'Lift'}]));
  assert.throws(()=>M.applyImageOps(d,[{op:'remove_pose',name:'Lift'}],{actor:'agent',scope:{layers:['arm']}}));
  s.apply(id,[{op:'lock_layer',layer:'right',locked:true}]);
  assert.throws(()=>s.apply(id,[op]));
  s.undo(id);
  s.apply(id,[{op:'resize',mode:'scale',w:24,h:24}]);
  s.close(id);
  assert.equal(s.snapshot(id).doc.poses[0].joints.find(k=>k.layer==='arm').dx,4);
});
test('Pose Studio · append transition as a single reversible edit with exact duration and copied hitbox',t=>{
  const s=studio(t),id=character(s),hitbox={x:5,y:3,w:30,h:42};
  const d=s.apply(id,[{op:'auto_rig'},{op:'set_frame',frame:'f1',hitbox,event:'hello'},
    {op:'save_pose',name:'Rest',frame:'f1'},
    {op:'key_pose',layer:'body',frame:'f1',angle:35},
    {op:'save_pose',name:'Lean',frame:'f1'}]).doc;
  const op={op:'pose_clip',name:'Bend',frame:'f1',start:'Rest',pose:'Lean',count:12,fps:12};
  const next=s.previewOps(id,[op]).draft.doc;
  assert.deepEqual(next.frames[0],d.frames[0]);
  assert.equal(next.frames.slice(1).reduce((n,f)=>n+f.ms,0),1000);
  assert.ok(next.frames.slice(1).every(f=>!f.event&&f.hitbox.w===hitbox.w));
  assert.equal(next.layers.find(l=>l.id==='body').joint.keys.at(-1).angle,35);
  s.keepDraft(id);
  assert.throws(()=>s.apply(id,[op]));
  assert.deepEqual(s.undo(id).doc,d);
});
test('Skeleton · editor and agent share rig solver and mesh identity', () => {
  assert.equal(
    fs.readFileSync(path.join(__dirname, '../desktop/studio/motion.cjs'), 'utf8').replace(/\r\n/g, '\n'),
    build('lab/motion.ts'),
  );
  const data = Uint8ClampedArray.from({ length: 8 * 7 * 4 }, (_, i) => i);
  assert.deepEqual(
    warp(
      data,
      8,
      7,
      [
        { x: 0, y: 0 },
        { x: 8, y: 0 },
        { x: 0, y: 7 },
        { x: 8, y: 7 },
      ],
      2,
    ),
    data,
  );
});
test('Rig + IK in world space, branch selection, draft isolation, undo and persistence', (t) => {
  const s = studio(t),
    id = character(s),
    initial = s.snapshot(id).doc;
  const rig = { op: 'auto_rig' },
    ik = { op: 'ik_2d', frame: 'f1', layer: 'child', tip: { x: 13, y: 30 }, target: { x: 22, y: 21 } };
  assert.throws(() => s.previewOps(id, [rig, { ...ik, layer: 'missing' }]));
  assert.equal(s.snapshot(id).draft, null);
  const snap = s.previewOps(id, [rig, { op: 'key_pose', frame: 'f1', layer: 'body', angle: 12 }, ik]);
  assert.deepEqual(snap.doc, initial);
  const d = snap.draft.doc;
  assert.equal(d.layers.find((l) => l.id === 'child').joint.parent, 'arm');
  const p = cutPose(d, 'f1').get('child');
  assert.ok(Math.abs(p.x + 13 * p.cos - 30 * p.sin - 22) < 0.01);
  assert.ok(Math.abs(p.y + 13 * p.sin + 30 * p.cos - 21) < 0.01);
  s.keepDraft(id);
  assert.deepEqual(s.undo(id).doc, initial);
  assert.deepEqual(s.redo(id).doc, d);
  assert.throws(() => M.applyImageOps(d, [{ ...ik, flip: true }], { actor: 'agent', scope: { layers: ['child'] } }));
  assert.throws(() => M.applyImageOps(d, [ik], { actor: 'agent', scope: { region: { x: 0, y: 0, w: 1, h: 1 } } }));
});
test('Agent · editable clip, secondary motion, skins, states and world persist through reopen', (t) => {
  const s = studio(t),
    id = character(s);
  const world = { hour: 8, biome: 2, seed: 23, cells: Array(576).fill(1) };
  s.beginDraft(id);
  s.applyDraft(id, [
    { op: 'auto_rig' },
    { op: 'motion_2d', motion: 'Run', fps: 12, count: 8 },
    { op: 'spring_2d', layer: 'child', from: 1, to: 8 },
    { op: 'set_game', states: { run: 'Run' }, skins: [{ name: 'Test', layers: ['body'] }] },
    { op: 'set_world', ...world },
  ]);
  s.finishDraft(id, { auto: true });
  s.apply(id, [{ op: 'set_frame', frame: 2, event: 'move' }]);
  s.save(id);
  s.close(id);
  const d = s.snapshot(id).doc;
  assert.deepEqual(d.game, { states: { run: 'Run' }, skins: [{ name: 'Test', layers: ['body'] }] });
  assert.deepEqual(d.world, world);
  assert.equal(d.frames[1].event, 'step');
  assert.equal(d.frames.length, 9);
  assert.equal(d.layers.find((l) => l.id === 'child').joint.keys.length, 9);
  assert.deepEqual(s.apply(id, [{ op: 'set_tags', tags: [] }]).doc.game.states, {});
});
const { findGodot, checkInGodot } = require('../desktop/studio/godot.cjs');
const exe = findGodot();
test(
  'Godot · Animated SpriteFrames and joint scene import with correct timing and hierarchy',
  { skip: !exe },
  async (t) => {
    const s = studio(t),
      id = character(s),
      doc = s.apply(id, [{ op: 'auto_rig' }, { op: 'motion_2d', motion: 'Wave', fps: 10, count: 10 }]).doc;
    const result = await s.engineCheck(id, exe);
    assert.ok(result.ok, result.text);
    assert.deepEqual(result.result.clips, [{ name: 'wave', count: 10, length: 1 }]);
    const files = await s.build(id, 'rig2d');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-2d-gd-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 }));
    const [rig] = await checkInGodot(exe, files, dir);
    assert.ok(rig.ok);
    assert.deepEqual(rig.errors, []);
    assert.equal(rig.clips[0].tracks, doc.layers.length * 3);
    const { jointHandle } = require('../desktop/studio/anim.cjs');
    for (const pose of rig.poses.wave) {
      const f = doc.frames[1 + Math.floor(pose.q * 10)];
      const p = jointHandle(doc, doc.layers.find((l) => l.id === 'child').joint, f.id);
      const [x, y] = pose.nodes.Joint_child;
      assert.ok(Math.hypot(x - p.x, y - p.y) < 0.01, JSON.stringify({ pose, p }));
    }
  },
);
test('Unity + Paper2D · frame edges, clip IDs, timing and event metadata', async (t) => {
  const s = studio(t),
    id = character(s);
  s.apply(id, [{ op: 'auto_rig' }, { op: 'motion_2d', motion: 'Run', fps: 24, count: 12 }]);
  const unity = await s.build(id, 'unity2d'),
    unreal = await s.build(id, 'unreal2d');
  assert.equal(unity[2].name, 'AmeeSpriteImporter.cs.txt');
  assert.match(unity[2].data.toString(), /SetSpriteRects/);
  const sheet = JSON.parse(unity[1].data),
    paper = JSON.parse(unreal[2].data);
  assert.equal(paper.meta.image, unity[0].name);
  assert.equal(paper.frames.length, 13);
  assert.equal(sheet.frames[1].event, 'step');
  assert.equal(sheet.animations[0].id, 'run');
  assert.equal(
    sheet.frames.slice(1).reduce((n, f) => n + f.ms, 0),
    500,
  );
  for (const { frame: f } of paper.frames) {
    assert.ok(f.x + f.w <= paper.meta.size.w && f.y + f.h <= paper.meta.size.h);
  }
});
test('Agent · cutout preserves pixels, mesh and actor tools can inspect appended animation', async (t) => {
  const s = studio(t),
    id = character(s);
  const { StudioTools } = require('../desktop/studio/tools.cjs');
  const tools = new StudioTools(s),
    run = { id };
  const flat = (d) => M.flatten(d, 'f1', s.io).data;
  const before = flat(s.snapshot(id).doc);
  s.beginDraft(id);
  const r = await tools.apply_ops(
    {
      ops: [
        {
          op: 'cut_part',
          layer: 'child',
          id: 'hand',
          name: 'Hand L',
          points: [
            [9, 26],
            [18, 26],
            [18, 31],
            [9, 31],
          ],
          defer: true,
        },
        {
          op: 'mesh_2d',
          side: 2,
          layer: 'hand',
          points: [
            [0, 0],
            [48, 0],
            [0, 48],
            [48, 48],
          ],
        },
        { op: 'auto_rig' },
        { op: 'motion_2d', motion: 'Idle', count: 24 },
        { op: 'motion_2d', motion: 'Wave' },
      ],
    },
    run,
  );
  assert.equal(JSON.parse(r.text).frames, 33);
  assert.deepEqual(flat(s.docOf(id, 'draft')), before);
  const d = s.docOf(id, 'draft'),
    f = d.frames[29];
  const pose = JSON.parse(tools.asset_read({ frame: f.id }, run).text);
  assert.equal(pose.joints.find((j) => j.layer === 'hand').parent, 'child');
  assert.ok(pose.bounds.w > 0);
  const sheet = await tools.render_view({ clip: 'Wave' }, run);
  assert.equal(sheet.images[0].mime, 'image/png');
  assert.equal(sheet.text, 'Wave · 8 frames');
  assert.ok((await tools.render_view({ clip: 'Missing' }, run)).isError);
});
test('Pin the hand across a moving clip without rewriting earlier keys', (t) => {
  const s = studio(t),
    id = character(s);
  const d = s.apply(id, [{ op: 'auto_rig' }, { op: 'motion_2d', motion: 'Idle', count: 8 }]).doc;
  const after = s.apply(id, [
    { op: 'ik_2d', layer: 'child', from: 1, to: 8, tip: { x: 13, y: 30 }, target: { x: 19, y: 20 } },
  ]).doc;
  assert.deepEqual(cutPose(d, 'f1'), cutPose(after, 'f1'));
  for (const f of after.frames.slice(1)) {
    const p = cutPose(after, f.id).get('child');
    assert.ok(Math.abs(p.x + 13 * p.cos - 30 * p.sin - 19) < 0.01);
    assert.ok(Math.abs(p.y + 13 * p.sin + 30 * p.cos - 20) < 0.01);
  }
});
function editorModule(name) {
  const ts = require('typescript');
  const source = fs.readFileSync(path.join(__dirname, '../src/studio/lab/' + name + '.ts'), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const result = {};
  new Function('exports', 'require', js)(result, () => require('../desktop/studio/anim.cjs'));
  return result;
}
test('Motion Lab · root translation scales, rotations cross 180 degrees and marker tracking ignores background', () => {
  const { blend, retarget, centroid } = editorModule('tracks');
  const model = (h) => ({
    parts: [{ id: 'root', t: [4, 3, 2] }],
    rig: { bones: [{ head: [0, 0, 0], tail: [0, 0, h] }] },
  });
  const clip = (prop, v) => ({ length: 10, tracks: [{ bone: 'root', prop, keys: [{ f: 0, v }] }] });
  const [track] = retarget(model(1), model(2), clip('t', [0, 2, 1]), { 'bone/root': 'root' });
  assert.deepEqual(track.keys[0].v, [0, 4, 2]);
  const [blended] = blend(model(1), clip('r', [170, 0, 0]), clip('r', [-170, 0, 0]), 0.5);
  assert.equal(blended.keys[0].v[0], 180);
  const data = Uint8ClampedArray.from([0, 0, 0, 255, ...[1, 2, 3].flatMap(() => [233, 9, 9, 255])]);
  assert.deepEqual(centroid({ width: 4, data }, [235, 8, 8], 5), [2, 0]);
});
test('World · terrain and autotile boundaries create valid 3D documents', () => {
  const { terrain, mask, environment } = editorModule('terrain'),
    D = require('../desktop/studio/document.cjs');
  assert.equal(mask(Array(576).fill(1), 31), 12);
  for (const seed of [1, 49, 51, 212, 999]) {
    const ops = environment({ seed, hour: 17, biome: seed % 3, cells: terrain(seed) });
    assert.deepEqual(terrain(seed), terrain(seed));
    const { doc } = D.applyOps(D.createModel(), ops);
    assert.equal(doc.hour, 17);
    assert.ok(doc.parts.length >= 10);
    assert.equal(D.sanitizeModel(doc).parts.length, doc.parts.length);
  }
});

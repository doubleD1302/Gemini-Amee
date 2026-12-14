'use strict';
require('./helpers/studio-exclusive.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { chromium } = require('@playwright/test');
const { reference, browserCheck } = require('./helpers/studio-three.cjs');
const { BlenderWorker, findBlender } = require('../desktop/studio/blender.cjs');
const { StudioService } = require('../desktop/studio/service.cjs');
const I = require('../desktop/studio/images.cjs'), R = require('../desktop/studio/rigs.cjs');

test('three.js thật: GLB và Godot giữ cỡ, ảnh phủ, màu chuyển, xương và động tác', {
  skip: !findBlender() || !fs.existsSync(chromium.executablePath()), timeout: 180000
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-three-'));
  const worker = new BlenderWorker({ dir: path.join(dir, 'worker'), blobs: path.join(dir, 'blobs') });
  const svc = new StudioService({ dir, worker, thumbMs: 1e8 });
  t.after(async () => {
    svc.closeAll();
    worker.kill();
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 12, retryDelay: 100 });
  });
  const { id } = svc.create({ kind: 'model', type: 'character', style: 'ps1', name: 'Người máy' });
  const tex = I.create(64, 64, [231, 42, 18, 255]);
  I.rect(tex, 0, 0, 32, 32, [25, 190, 220]);
  svc.apply(id, [
    { op: 'set_rig', rig: R.makeRig('humanoid', 1.8) },
    { op: 'set_material', id: 'ao', texture: svc.putImage(tex), color: '#dedede' },
    { op: 'add_part', id: 'than', bone: 'hips', src: { kind: 'box', size: [.5, .35, .72] }, t: [0, 0, 1.1],
      material: 'ao', mods: [{ type: 'uv', mode: 'box', scale: 1 }] },
    { op: 'add_part', id: 'dau', bone: 'head', src: { kind: 'box', size: [.4, .4, .4] }, t: [0, 0, 1.67],
      mods: [{ type: 'gradient', axis: 'z', from: '#770012', to: '#fce038' }] }
  ]);
  svc.apply(id, [R.makeMotion(svc.session(id).doc, 'di-bo')]);
  const ref = await reference(svc, id);
  const glb = (await svc.build(id, 'glb'))[0].data, godot = (await svc.build(id, 'godot'))[0].data;
  const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  assert.equal(json.samplers[0].minFilter, 9728);
  const [web, game] = await browserCheck([{ ref, glb, godot }]);
  assert.equal(web.gradients, 1);
  assert.equal(web.maps, 1);
  assert.equal(game.maps, 2);
  assert.ok(web.samples >= 5 * 21);
});

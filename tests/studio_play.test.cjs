'use strict';
require('./helpers/studio-exclusive.cjs');
// Động tác qua Blender thật rồi phát trong Godot thật (bỏ qua khi máy thiếu một trong hai).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const D = require('../desktop/studio/document.cjs');
const A = require('../desktop/studio/anim.cjs');
const R = require('../desktop/studio/rigs.cjs');
const { StudioService } = require('../desktop/studio/service.cjs');
const { BlenderWorker, findBlender } = require('../desktop/studio/blender.cjs');
const { findGodot } = require('../desktop/studio/godot.cjs');

const has = !!findBlender(), godot = findGodot();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-play-'));
const worker = new BlenderWorker({ dir: path.join(dir, 'b'), blobs: path.join(dir, 'data', 'blobs') });
const svc = new StudioService({ dir: path.join(dir, 'data'), worker, getRoot: () => '' });
test.after(async () => {
  // Cancel thumbnail timers and let already queued renders finish before stopping Blender.
  svc.closeAll();
  await worker._queue;
  worker.kill();
  await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 16, retryDelay: 100 });
});

/** Người que: thân uốn theo xương, đầu và mũ gắn cứng, kiếm quay riêng. */
function hero() {
  const s = svc.create({ kind: 'model', name: 'Người que', type: 'character' }), id = s.id;
  const act = ops => svc.apply(id, ops);
  act([{ op: 'set_rig', rig: R.makeRig('humanoid', 1.8) },
    { op: 'add_part', id: 'than', src: { kind: 'tube', path: [[0, 0, 1.45], [0, 0, .9], [.1, 0, .85], [.1, -.01, .49], [.1, .01, .03]], r: .09 }, t: [0, 0, 0], bone: 'auto' },
    { op: 'add_part', id: 'dau', src: { kind: 'sphere', r: .16 }, t: [0, 0, 1.66], bone: 'head' }, { op: 'add_part', id: 'mu', parent: 'dau', src: { kind: 'cylinder', r: .1, h: .1 }, t: [0, 0, .2], s: [1, 1.4, 1] },
    { op: 'add_part', id: 'kiem', src: { kind: 'box', size: [.04, .04, .6] }, t: [-.55, 0, .9], r: [20, 0, 0], bone: 'hand-r' }, { op: 'add_part', id: 'dia', src: { kind: 'cylinder', r: .5, h: .04 }, t: [0, 0, -.02] }]);
  const doc = () => svc.session(id).doc;
  for (const m of ['di-bo', 'chem', 'nhay']) act([R.makeMotion(doc(), m)]);
  act([R.makeMotion(doc(), 'xoay-tron', { part: 'dia' }), R.makeMotion(doc(), 'rung', { part: 'kiem' })]);
  return { id, doc };
}

test('lưới uốn theo xương trong Blender khớp với cách tính của giao diện', { skip: !has, timeout: 120_000 }, async () => {
  const { id, doc } = hero(), d = doc(), r = await svc.sync(id), m = r.parts.find(p => p.id === 'than').mesh, bytes = (k, T) => { const b = Buffer.from(m[k], 'base64'); return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
  const pos = bytes('pos', Float32Array), si = bytes('si', Uint8Array), sw = bytes('sw', Float32Array), out = new Float32Array(pos.length), c = d.clips.find(x => x.id === 'di-bo'), p = A.poseAt(d, c, 5);
  assert.equal(si.length, pos.length / 3 * 4);
  for (let i = 0; i < sw.length; i += 4) assert.ok(Math.abs(sw[i] + sw[i + 1] + sw[i + 2] + sw[i + 3] - 1) < 1e-4);
  A.skin(pos, null, si, sw, d.rig.bones.map(b => b.id), p.bones, p.parts.than, out, null);
  const lo = [9, 9, 9], hi = [-9, -9, -9];
  for (let i = 0; i < out.length; i++) { lo[i % 3] = Math.min(lo[i % 3], out[i]); hi[i % 3] = Math.max(hi[i % 3], out[i]); }
  const only = D.applyOps(d, d.parts.filter(x => x.id !== 'than' && !x.parent).map(x => ({ op: 'remove_part', part: x.id }))).doc;
  const b = await worker.request('bounds', { doc: only, pose: A.poseAt(only, c, 5) });
  for (let k = 0; k < 3; k++) { assert.ok(Math.abs(lo[k] - b.min[k]) < 1e-3, `${lo} ${b.min}`); assert.ok(Math.abs(hi[k] - b.max[k]) < 1e-3, `${hi} ${b.max}`); }
  const png = await svc.clipSheet(d, 'di-bo', { size: 128 });
  assert.ok(png.length > 5000);
});
test('phát trong Godot đúng từng vị trí như trong Studio, đủ động tác', { skip: !has || !godot, timeout: 240_000 }, async () => {
  const { id } = hero(), r = await svc.engineCheck(id, godot);
  assert.equal(r.ok, true, r.text);
  assert.deepEqual(r.result.clips.map(c => c.name).sort(), ['chem', 'di-bo', 'nhay', 'rung-kiem', 'xoay-tron-dia']);
  assert.ok(r.result.bones === 19);
  assert.deepEqual(r.result.events.map(e => [e.clip, e.frame, e.name]), [['chem', 10, 'trúng'], ['nhay', 8, 'rời đất'], ['nhay', 22, 'chạm đất']]);
  for (const e of r.result.events) {
    const c = svc.session(id).doc.clips.find(x => x.id === e.clip);
    assert.ok(Math.abs(e.seconds - e.frame / c.fps) < .0001);
  }
});
test('mẫu xuất theo engine: tên tệp, đuôi vòng lặp cho Godot, FBX đúng cỡ khi đọc lại', { skip: !has, timeout: 240_000 }, async () => {
  const { id, doc } = hero(), names = async f => (await svc.build(id, f)).map(x => x.name);
  const [glb] = await svc.build(id, 'godot'), json = JSON.parse(glb.data.subarray(20, 20 + glb.data.readUInt32LE(12)));
  assert.deepEqual(json.animations.map(a => a.name).sort(), ['chem', 'di-bo-loop', 'nhay', 'rung-kiem', 'xoay-tron-dia-loop'].sort());
  assert.deepEqual(await names('unity'), ['nguoi-que.fbx', 'nguoi-que.events.json']);
  assert.deepEqual(await names('unreal'), ['SK_NguoiQue.fbx', 'SK_NguoiQue.events.json']);
  svc.apply(id, [{ op: 'set_clip', id: 'chem', events: [{ f: 7, name: 'vung tay' }] }]);
  assert.throws(() => svc.apply(id, [{op:'set_clip', id:'chem', length:5}]), /sự kiện/);
  const [, sidecar] = await svc.build(id, 'glb');
  assert.deepEqual(JSON.parse(sidecar.data).events[0].name, 'vung tay');
  svc.undo(id);
  assert.equal(svc.session(id).doc.clips.find(c=>c.id==='chem').events[0].name,'trúng');
  const box = svc.create({ kind: 'model', name: 'Thùng gỗ', type: 'prop' });
  svc.apply(box.id, [{ op: 'add_part', id: 'a', src: { kind: 'box', size: [1, 2, 3] }, t: [0, 0, 1.5] }]);
  for (const [f, name] of [['unity', 'thung-go.fbx'], ['unreal', 'SM_ThungGo.fbx']]) {
    const [x] = await svc.build(box.id, f), file = path.join(dir, `${f}-${x.name}`);
    assert.equal(x.name, name);
    fs.writeFileSync(file, x.data);
    const back = await svc.importFile(file), c = await worker.request('check', { doc: svc.session(back.id).doc });
    [1, 2, 3].forEach((v, i) => assert.ok(Math.abs(c.size[i] - v) < 1e-3, `${f}: ${c.size}`));
  }
  assert.ok(doc().clips.length);
});
test('bộ phận xoay nghiêng: cỡ đo trong Godot bằng cỡ trong Studio', { skip: !has || !godot, timeout: 120_000 }, async () => {
  const s = svc.create({ kind: 'model', name: 'Chân nghiêng', type: 'prop' });
  svc.apply(s.id, [{ op: 'add_part', id: 'a', src: { kind: 'cylinder', r: .05, h: 1 }, t: [0, 0, .6], r: [25, 35, 20] }, { op: 'add_part', id: 'b', src: { kind: 'box', size: [.1, .1, 1] }, t: [.3, 0, .6], r: [-30, 20, 0] }]);
  const r = await svc.engineCheck(s.id, godot);
  assert.equal(r.ok, true, r.text);
});
test('xuất sang engine giữ màu chuyển, đúng chỗ bộ phận con và đúng dáng nghỉ', { skip: !has || !godot, timeout: 240_000 }, async () => {
  const { checkInGodot } = require('../desktop/studio/godot.cjs');
  const s = svc.create({ kind: 'model', name: 'Hòm màu', type: 'prop' });
  svc.apply(s.id, [{ op: 'set_material', id: 'do', color: '#a03020' },
    { op: 'add_part', id: 'a', src: { kind: 'box', size: [.6, .4, .4] }, t: [0, 0, .2], material: 'do', mods: [{ type: 'gradient', from: '#202020', to: '#ffffff', axis: 'z' }] },
    { op: 'add_part', id: 'b', parent: 'a', src: { kind: 'cylinder', r: .05, h: .5 }, t: [.2, 0, .4], r: [30, 20, 0], material: 'do' }]);
  const doc = svc.session(s.id).doc, c = await worker.request('check', { doc }), json = b => JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)));
  const r = await svc.engineCheck(s.id, godot);
  assert.equal(r.ok, true, r.text);
  const plain = json((await svc.buildDoc(doc, 'glb'))[0].data), game = json((await svc.buildDoc(doc, 'godot'))[0].data);
  assert.ok(plain.meshes.some(m => m.primitives.some(p => 'COLOR_0' in p.attributes)), 'GLB thường giữ màu theo đỉnh');
  assert.ok(game.images?.length, 'mẫu Godot nướng chỗ chuyển màu vào ảnh');
  const look = async (d, f) => { const files = await svc.buildDoc(d, f), out = fs.mkdtempSync(path.join(dir, 'g-')); return (await checkInGodot(godot, files, out))[0]; };
  for (const f of ['unity', 'unreal']) {
    const g = await look(doc, f);
    [c.size[0], c.size[2], c.size[1]].forEach((v, i) => assert.ok(Math.abs(g.size[i] - v) < .005, `${f}: ${g.size} ≠ ${c.size}`));
    assert.equal(g.tints.a[3], 1, `${f}: chỗ chuyển màu phải thành ảnh`);
    c.parts.find(p => p.id === 'b').tint.forEach((v, i) => assert.ok(Math.abs(v - g.tints.b[i]) < .01, `${f}: màu vật liệu ${g.tints.b}`));
  }
  const h = hero().doc(), k = await worker.request('check', { doc: h });
  for (const f of ['unity', 'unreal']) { const g = await look(h, f); [k.size[0], k.size[2], k.size[1]].forEach((v, i) => assert.ok(Math.abs(g.size[i] - v) < .02, `${f} dáng nghỉ: ${g.size} ≠ ${k.size}`)); }
});

test('cọ trọng số qua Blender: GLB nhập lại giữ từng nhóm đỉnh, khoá và hoàn tác', {skip:!has,timeout:120000}, async () => {
  const {id} = svc.create({kind:'model',name:'Thử da'});
  svc.apply(id,[{op:'use_rig',template:'humanoid',height:1.8},
    {op:'add_part',id:'than',bone:'auto',src:{kind:'box',size:[.5,.4,.8]},t:[0,0,1]}]);
  const rows = Object.fromEntries(Array.from({length:8},(_,i)=>[i,[['hips',.1+i/10],['chest',.9-i/10]]]));
  const stroke = {op:'set_weights',part:'than',count:8,rows};
  assert.throws(()=>svc.apply(id,[{...stroke,rows:{1:[['hips',.4]]}}]),/trọng số/);
  svc.apply(id,[stroke]);
  const d=svc.session(id).doc;
  assert.deepEqual(D.sanitizeModel(d).parts[0].skin,d.parts[0].skin);
  assert.throws(()=>D.applyOps(d,[{...stroke,rows:{1:[['head',1]]}}],{actor:'agent',scope:{parts:[]}}),/phạm vi/);
  const locked=D.applyOps(d,[{op:'lock_part',part:'than',locked:true}],{actor:'user'}).doc;
  assert.throws(()=>D.applyOps(locked,[{...stroke,rows:null}],{actor:'user'}),/khoá/);
  const first=(await svc.sync(id)).parts[0];
  const [file]=await svc.build(id,'glb'), f=path.join(dir,file.name);
  fs.writeFileSync(f,file.data);
  const imported=await svc.importFile(f), back=svc.session(imported.id).doc;
  assert.equal(back.rig.bones.length,19);
  const part=back.parts[0], weights=Object.values(part.skin.rows);
  assert.equal(weights.length,part.skin.count);
  const expected=new Set(Object.values(rows).map(r=>r[0][1].toFixed(3)));
  for(const row of weights) {
    assert.equal(row.length,2);
    const map=Object.fromEntries(row);
    assert.ok(Math.abs(map.hips+map.chest-1)<1e-5);
    assert.ok(expected.has(map.hips.toFixed(3)));
  }
  assert.equal(new Set(weights.map(row=>Object.fromEntries(row).hips.toFixed(3))).size,8);
  const restored=(await svc.sync(imported.id)).parts[0];
  assert.ok(restored.mesh.sw);
  // GLB tách đỉnh ở cạnh cứng. So từng điểm theo toạ độ thế giới thay vì thứ tự đỉnh.
  function positions(doc, item) {
    const m=A.partMatrices(doc,{parts:{}},null)[item.id], buf=Buffer.from(item.mesh.pos,'base64');
    const p=new Float32Array(buf.buffer,buf.byteOffset,buf.length/4);
    return Array.from({length:p.length/3},(_,i)=>A.apply(m,p.slice(i*3,i*3+3)));
  }
  const orig=positions(d,first);
  for(const [i,p] of positions(back,restored).entries()) {
    const v=orig.findIndex(q=>p.every((x,j)=>Math.abs(q[j]-x)<1e-5));
    assert.ok(v>=0,'Lệch điểm '+p);
    assert.ok(Math.abs(Object.fromEntries(part.skin.rows[i]).hips-rows[v][0][1])<1e-4,'Sai trọng số tại '+p);
  }
  svc.undo(id);
  assert.ok(!svc.session(id).doc.parts[0].skin);
  assert.notEqual((await svc.sync(id)).parts[0].key,first.key);
});

test('LOD tĩnh: Godot nạp đúng cảnh và dải khoảng cách, Unity và Unreal giữ cỡ khi giảm lưới', {skip:!has, timeout:240000}, async () => {
  const {id}=svc.create({kind:'model',name:'Thử LOD'});
  svc.apply(id,[{op:'add_part',id:'than',src:{kind:'sphere',segments:32,rings:24,r:.5},t:[0,0,.5]},
    {op:'add_part',id:'con',parent:'than',src:{kind:'sphere',r:.2},t:[0,0,.6]}]);
  const before=svc.session(id).doc;
  const files=await svc.build(id,'godot_lod');
  assert.equal(files.length,4);
  if (godot) {
    const {checkInGodot}=require('../desktop/studio/godot.cjs');
    const [a,b,c,scene]=await checkInGodot(godot,files,path.join(dir,'lodcheck'));
    assert.ok(a.tris>b.tris && b.tris>c.tris);
    assert.ok(scene.ok);
    assert.deepEqual(scene.ranges,[['Mesh_LOD0',0,10],['Mesh_LOD1',10,30],['Mesh_LOD2',30,0]]);
  }
  for (const engine of ['unity','unreal']) {
    const list=await svc.build(id,engine+'_lod'), tris=[];
    assert.equal(list.length,3);
    for (const [i,item] of list.entries()) {
      assert.equal(item.name,(engine==='unity'?'thu-lod':'SM_ThuLod')+'_LOD'+i+'.fbx');
      const p=path.join(dir,item.name);
      fs.writeFileSync(p,item.data);
      const imported=await svc.importFile(p);
      const check=await worker.request('check',{doc:svc.session(imported.id).doc});
      assert.ok(Math.abs(check.size[2]-1.3)<.05,JSON.stringify(check.size));
      tris.push(check.tris);
    }
    assert.ok(tris[0]>tris[1] && tris[1]>tris[2]);
  }
  assert.deepEqual(svc.session(id).doc,before);
});

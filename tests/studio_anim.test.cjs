'use strict';
// Toán hoạt hình, bộ xương mẫu và thư viện động tác của Studio.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const A = require('../desktop/studio/anim.cjs');
const R = require('../desktop/studio/rigs.cjs');
const D = require('../desktop/studio/document.cjs');

test('kéo tâm khớp theo lớp cha xoay, giữ nguyên các mốc và giới hạn trong ảnh',()=>{
  const joint={x:30,y:20,parent:'cha',keys:[{frame:'f1',angle:50,dx:3,dy:2}]};
  const doc={frames:[{id:'f1',ms:100}],layers:[{id:'cha',joint:{x:20,y:20,parent:null,keys:[{frame:'f1',angle:90,dx:2,dy:-1}]}},{id:'con',joint}]};
  const pin=A.jointHandle(doc,joint,'f1');
  assert.ok(Math.abs(pin.x-20)<1e-6 && Math.abs(pin.y-32)<1e-6);
  assert.deepEqual(pin.move(5,7,64,64),{...joint,x:37,y:15});
  assert.deepEqual(pin.move(-200,-100,64,64),{...joint,x:0,y:64});
  assert.equal(joint.x,30);
});
const { build } = require('../scripts/make-studio-anim.cjs');

const near = (a, b, e = 1e-6, m = '') => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < e, `${m} ${a} ≠ ${b}`));
const rigDoc = (t, h = 1.8) => { const d = D.createModel(); d.rig = R.makeRig(t, h); return d; };

test('bản cjs của tiến trình chính khớp với anim.ts', () => {
  assert.equal(fs.readFileSync(path.join(__dirname, '..', 'desktop', 'studio', 'anim.cjs'), 'utf8').replace(/\r\n/g, '\n'), build(), 'chạy: node scripts/make-studio-anim.cjs');
});
test('ma trận và góc Euler đi về khớp nhau, kể cả lúc cần chọn cách viết gần góc cũ', () => {
  for (const r of [[0, 0, 0], [30, -40, 170], [-120, 60, 10], [10, 90, 0], [200, 10, -300]]) {
    const m = A.trs([1, 2, 3], r, [1, 1, 1]);
    near(A.trs([1, 2, 3], A.euler(m), [1, 1, 1]), m, 1e-6);
    near(A.trs([1, 2, 3], A.euler(m, r), [1, 1, 1]), m, 1e-6);
    near(A.mul(m, A.invert(m)), A.identity(), 1e-9);
  }
  near(A.euler(A.trs([0, 0, 0], [0, 0, 350], [1, 1, 1]), [0, 0, 340]), [0, 0, 350], 1e-6);
  near(A.turn(A.align([0, 0, -1], [0, 0, 1]), [0, 0, -1]), [0, 0, 1]);
});
test('mốc khung: đúng giá trị tại mốc, kiểu chuyển chạy từ 0 tới 1', () => {
  const keys = [{ f: 0, v: [0, 0, 0], ease: 'bounce' }, { f: 10, v: [10, 0, 0], ease: 'step' }, { f: 20, v: [30, 0, 0], ease: 'linear' }];
  for (const [f, x] of [[0, 0], [10, 10], [19, 10], [20, 30], [99, 30]]) near(A.sample(keys, f), [x, 0, 0]);
  for (const e of D.EASES) { assert.ok(Math.abs(A.ease(e, 0)) < 1e-9, e); if (e !== 'step') assert.ok(Math.abs(A.ease(e, 1) - 1) < 1e-9, e); }
});
test('IK chạm đích ở mọi hướng trong tầm, xa quá thì duỗi thẳng về phía đích, không gãy khớp ngược', () => {
  const b = R.makeRig('humanoid', 1.8).bones, ankle = b.find(x => x.id === 'foot-l').head, hip = b.find(x => x.id === 'thigh-l').head;
  for (const d of [[0, 0, .2], [0, -.3, .1], [.2, .25, .3], [0, 0, 0]]) for (const hips of [{}, { hips: { r: [12, 5, 30], t: [0, .05, -.1] } }]) {
    const goal = A.add(ankle, d), r = A.solveIK(b, hips, 'thigh-l', 'shin-l', goal), vals = { ...hips, 'thigh-l': { r: r['thigh-l'] }, 'shin-l': { r: r['shin-l'] } }, e = A.boneEnds(b, A.boneMatrices(b, vals));
    near(e['shin-l'].tail, goal, 2e-3, 'mắt cá');
    const bent = A.sub(e['thigh-l'].tail, A.mulS(A.add(e['thigh-l'].head, goal), .5));
    if (Math.hypot(...bent) > .05 && !hips.hips) assert.ok(bent[1] < 1e-3, `đầu gối gập ra sau ${bent}`);
  }
  const far = A.solveIK(b, {}, 'thigh-l', 'shin-l', [hip[0], hip[1] - 5, hip[2]]), e = A.boneEnds(b, A.boneMatrices(b, { 'thigh-l': { r: far['thigh-l'] }, 'shin-l': { r: far['shin-l'] } }));
  assert.ok(Math.abs(e['shin-l'].tail[2] - hip[2]) < .02 && e['shin-l'].tail[1] < -.7);
});
test('mọi động tác mẫu: lệnh hợp lệ, chân không trượt, không lún, vòng lặp khớp, không giật', () => {
  for (const [id, m] of Object.entries(R.MOTIONS)) for (const tpl of m.rigs.filter(Boolean)) for (const strength of [.6, 1, 1.4]) {
    const doc = rigDoc(tpl), next = D.applyOps(doc, [R.makeMotion(doc, id, { strength })]).doc, rep = A.checkMotion(next, next.clips[0]);
    assert.deepEqual(rep.issues.map(i => i.text), [], `${tpl}/${id}/${strength} ${JSON.stringify(rep)}`);
    if (/di-bo|chay|thu-di/.test(id)) assert.ok(rep.feet.length >= 2 && rep.feet.every(f => f.speed > .2 && f.contact > .2), `${id} ${JSON.stringify(rep.feet)}`);
  }
});
test('kiểm tra động tác bắt được chân trượt, chân lún và vòng lặp hở', () => {
  const doc = rigDoc('humanoid'), walk = R.makeMotion(doc, 'di-bo');
  const slide = { ...walk, tracks: [...walk.tracks.filter(t => t.prop !== 't'), { bone: 'hips', prop: 't', keys: [{ f: 0, v: [0, -.5, 0] }, { f: 12, v: [0, .5, 0] }, { f: 24, v: [0, -.5, -.2] }] }] };
  const codes = A.checkMotion(doc, D.applyOps(doc, [slide]).doc.clips[0]).issues.map(i => i.code);
  for (const c of ['slip', 'sink', 'loop']) assert.ok(codes.includes(c), `${c}: ${codes}`);
});
test('bộ phận gắn xương đi theo xương, con của nó đi theo, bộ phận không gắn đứng yên', () => {
  const d = D.applyOps(rigDoc('humanoid'), [
    { op: 'add_part', id: 'mu', src: { kind: 'box' }, t: [0, 0, 1.7] }, { op: 'add_part', id: 'long', src: { kind: 'box' }, t: [0, 0, .2], parent: 'mu' }, { op: 'add_part', id: 'nen', src: { kind: 'box' } },
    { op: 'set_part', part: 'mu', bone: 'head' }, { op: 'set_clip', id: 'c', name: 'c', length: 10, tracks: [{ bone: 'hips', prop: 't', keys: [{ f: 0, v: [0, 0, 0] }, { f: 10, v: [0, 0, 1] }] }] }]).doc;
  const p = A.poseAt(d, d.clips[0], 10).parts;
  near([p.mu[11], p.long[11], p.nen[11]], [2.7, 2.9, 0]);
});
test('thao tác của AI: gắn xương mẫu, thêm động tác, với tay tới đích; tham chiếu sai bị từ chối', () => {
  let d = D.applyOps(D.createModel(), [{ op: 'use_rig', template: 'humanoid', height: 1.6 }, { op: 'add_part', id: 'dau', src: { kind: 'sphere', r: .1 }, bone: 'head' }, { op: 'add_motion', motion: 'chem' }, { op: 'add_motion', motion: 'di-bo', id: 'di', name: 'Đi chậm', strength: .6 }]).doc;
  assert.equal(d.rig.bones.length, 19);
  assert.deepEqual(d.clips.map(c => c.id), ['chem', 'di']);
  const goal = [-.3, -.35, 1.1];
  d = D.applyOps(d, [{ op: 'reach', clip: 'chem', f: 11, bone: 'forearm-r', target: goal, hint: [0, 1, 0] }]).doc;
  const p = A.poseAt(d, d.clips[0], 11);
  near(A.boneEnds(d.rig.bones, p.bones)['forearm-r'].tail, goal, 5e-3, 'cổ tay');
  for (const bad of [[{ op: 'use_rig', template: 'la' }], [{ op: 'add_motion', motion: 'la' }], [{ op: 'add_motion', motion: 'vay-tay', id: 'x' }, { op: 'reach', clip: 'x', f: 1, bone: 'khong-co', target: goal }], [{ op: 'set_part', part: 'dau', bone: 'khong-co' }]]) assert.throws(() => D.applyOps(d, bad), JSON.stringify(bad));
  assert.throws(() => D.applyOps(D.createModel(), [{ op: 'add_motion', motion: 'di-bo' }]), 'động tác cho xương cần có xương');
});

test('chồng khung 3D: bỏ khung trùng ở chỗ nối vòng, dừng ở biên clip thường', () => {
  const clip = {length:24,loop:true};
  assert.deepEqual(A.neighborFrames(clip,0),[23,1]);
  assert.deepEqual(A.neighborFrames(clip,24),[23,1]);
  assert.deepEqual(A.neighborFrames(clip,12),[11,13]);
  clip.loop=false;
  assert.deepEqual(A.neighborFrames(clip,0),[0,1]);
  assert.deepEqual(A.neighborFrames(clip,24),[23,24]);
});

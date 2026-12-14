'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../desktop/studio/schema.cjs');
const D = require('../desktop/studio/document.cjs');

const base = () => D.applyOps(D.createModel({ title: 'Rương' }), [
  { op: 'set_material', id: 'go', name: 'Gỗ', color: '#8a5a2b' },
  { op: 'set_material', id: 'sat', color: '#555', metallic: 1 },
  { op: 'add_part', id: 'than', name: 'Thân', material: 'go', src: { kind: 'box', size: [1, 0.6, 0.5] }, mods: [{ type: 'hollow', thickness: 0.04 }, { type: 'bevel' }] },
  { op: 'add_part', id: 'nap', name: 'Nắp', parent: 'than', t: [0, 0, 0.3], material: 'go', src: { kind: 'box', size: [1, 0.6, 0.1] } },
  { op: 'add_part', name: 'Đai sắt', parent: 'nap', material: 'sat', src: { kind: 'box', size: [0.1, 0.62, 0.12] } }
]).doc;

test('worker.py hỗ trợ đúng mọi hình gốc và thao tác trong schema', () => {
  const py = fs.readFileSync(path.join(__dirname, '../desktop/studio/worker.py'), 'utf8');
  const names = re => [...py.matchAll(re)].map(m => m[1]).sort();
  assert.deepEqual(names(/^def src_(\w+)\(/gm), Object.keys(S.SOURCES).sort());
  assert.deepEqual(names(/^def mod_(\w+)\(/gm), Object.keys(S.MODS).sort());
  for (const k of [...Object.keys(S.SOURCES), ...Object.keys(S.MODS)]) assert.ok(S.reference().includes(`- ${k} {`), k);
});

test('thêm bộ phận: mã sinh từ tên tiếng Việt, giá trị mặc định, vật liệu mới', () => {
  const d = base();
  assert.deepEqual(d.parts.map(p => p.id), ['than', 'nap', 'dai-sat']);
  assert.deepEqual(d.parts[0].mods.map(m => m.id), ['hollow', 'bevel']);
  assert.equal(d.parts[0].mods[0].open, '+z');
  assert.equal(d.materials.sat.color, '#555555');
});

test('lệnh lỗi ⇒ không áp dụng gì, báo rõ lệnh thứ mấy', () => {
  const d = base(), before = JSON.stringify(d);
  assert.throws(() => D.applyOps(d, [{ op: 'set_part', part: 'nap', t: [0, 0, 9] }, { op: 'set_part', part: 'khong-co', t: [0, 0, 0] }]), /Lệnh 2 \(set_part\).*khong-co/);
  assert.equal(JSON.stringify(d), before);
  assert.throws(() => D.applyOps(d, [{ op: 'set_src', part: 'nap', src: { size: [0, 1, 1] } }]), /nhỏ nhất/);
  assert.throws(() => D.applyOps(d, [{ op: 'constructor' }]), /không có lệnh/);
  assert.throws(() => D.applyOps(d, [{ op: 'add_mod', part: 'nap', mod: { type: '__proto__' } }]), /không có/);
});

test('cha con và phép cắt khối không được vòng; xoá bộ phận đang dùng để cắt bị từ chối', () => {
  const d = base();
  assert.throws(() => D.applyOps(d, [{ op: 'set_part', part: 'than', parent: 'dai-sat' }]), /vòng/);
  const cut = D.applyOps(d, [{ op: 'add_mod', part: 'than', mod: { type: 'boolean', part: 'nap' } }]).doc;
  assert.throws(() => D.applyOps(cut, [{ op: 'add_mod', part: 'nap', mod: { type: 'boolean', part: 'than' } }]), /vòng/);
  assert.throws(() => D.applyOps(cut, [{ op: 'remove_part', part: 'nap', keep_children: true }]), /cắt khối/);
});

test('khoá: agent và người dùng đều không sửa được bộ phận khoá; chỉ người dùng mở khoá', () => {
  const d = D.applyOps(base(), [{ op: 'lock_part', part: 'nap', locked: true }]).doc;
  for (const actor of ['user', 'agent']) assert.throws(() => D.applyOps(d, [{ op: 'set_part', part: 'nap', t: [0, 0, 1] }], { actor }), /đang khoá/);
  assert.throws(() => D.applyOps(d, [{ op: 'lock_part', part: 'nap', locked: false }], { actor: 'agent' }), /Chỉ người dùng/);
  assert.equal(D.applyOps(d, [{ op: 'lock_part', part: 'nap', locked: false }]).doc.parts[1].locked, undefined);
  // dời cha làm con khoá dịch theo; vật liệu dùng chung cũng không được đổi
  assert.throws(() => D.applyOps(d, [{ op: 'set_part', part: 'than', t: [1, 0, 0] }], { actor: 'agent' }), /con "nap" đang khoá/);
  assert.throws(() => D.applyOps(d, [{ op: 'set_material', id: 'go', color: '#ff0000' }], { actor: 'agent' }), /bộ phận khoá "nap"/);
  assert.throws(() => D.applyOps(d, [{ op: 'remove_part', part: 'than' }], { actor: 'agent' }), /đang khoá/);
  // sửa hình của cha mà không dời thì được
  D.applyOps(d, [{ op: 'set_src', part: 'than', src: { size: [1.2, 0.6, 0.5] } }], { actor: 'agent' });
});

test('phạm vi: agent chỉ sửa bộ phận được giao và bộ phận tự tạo', () => {
  const d = base(), opt = { actor: 'agent', scope: { parts: ['dai-sat'] } };
  assert.throws(() => D.applyOps(d, [{ op: 'set_part', part: 'nap', t: [0, 0, 1] }], opt), /ngoài phạm vi/);
  assert.throws(() => D.applyOps(d, [{ op: 'set_material', id: 'go', color: '#000000' }], opt), /ngoài phạm vi/);
  const r = D.applyOps(d, [{ op: 'set_material', id: 'sat', color: '#111111' }, { op: 'add_part', id: 'dinh', parent: 'dai-sat', src: { kind: 'ico' } }, { op: 'set_part', part: 'dinh', t: [1, 1, 1] }], opt);
  assert.deepEqual(r.created, ['dinh']);
});

test('thanh chỉnh: suy giá trị hiện tại, đổi nhiều nơi cùng lúc, mất đích thì tự bỏ', () => {
  let d = D.applyOps(base(), [{ op: 'add_param', id: 'rong', name: 'Rộng', min: 0.5, max: 2, bind: [{ part: 'than', path: 'src.size.0' }, { part: 'nap', path: 'src.size.0', mul: 1, add: 0.02 }] }]).doc;
  assert.equal(d.params[0].value, 1);
  assert.equal(d.parts[1].src.size[0], 1, 'tạo thanh chỉnh không làm model nhảy');
  const r = D.applyOps(d, [{ op: 'set_param', id: 'rong', value: 1.5 }]);
  assert.deepEqual(r.changed.sort(), ['nap', 'than']);
  assert.equal(r.doc.parts[0].src.size[0], 1.5);
  assert.equal(r.doc.parts[1].src.size[0], 1.52);
  assert.equal(D.applyOps(d, [{ op: 'set_param', id: 'rong', value: 99 }]).doc.params[0].value, 2);
  assert.throws(() => D.applyOps(d, [{ op: 'add_param', name: 'x', bind: [{ part: 'than', path: 'src.__proto__.x' }] }]), /Không có|không phải/);
  d = D.applyOps(d, [{ op: 'remove_part', part: 'than' }]).doc;
  assert.deepEqual([d.parts.length, d.params.length], [0, 0]);
  const b = D.applyOps(base(), [{ op: 'add_param', id: 'bo', name: 'Bo', min: 0.001, max: 0.1, bind: [{ part: 'than', path: 'mods.bevel.width' }] }]).doc;
  assert.equal(D.applyOps(b, [{ op: 'remove_mod', part: 'than', mod: 'bevel' }]).doc.params.length, 0);
});

test('ghép nháp: giữ thay đổi của người dùng khi hai bên cùng đổi một bộ phận', () => {
  const b = base();
  const mine = D.applyOps(b, [{ op: 'set_part', part: 'nap', r: [-60, 0, 0] }, { op: 'set_part', part: 'dai-sat', t: [0.4, 0, 0] }]).doc;
  const draft = D.applyOps(b, [{ op: 'set_part', part: 'dai-sat', t: [0.1, 0, 0] }, { op: 'set_src', part: 'than', src: { size: [2, 1, 1] } }, { op: 'add_part', id: 'khoa', src: { kind: 'box' } }], { actor: 'agent' }).doc;
  const r = D.mergeDraft(b, mine, draft);
  const get = id => r.doc.parts.find(p => p.id === id);
  assert.deepEqual(get('nap').r, [-60, 0, 0]);
  assert.deepEqual(get('dai-sat').t, [0.4, 0, 0]);
  assert.deepEqual(get('than').src.size, [2, 1, 1]);
  assert.ok(get('khoa'));
  assert.deepEqual(r.conflicts, ['bộ phận "dai-sat"']);
  const only = D.mergeDraft(b, b, draft, ['khoa']).doc;
  assert.deepEqual(only.parts.find(p => p.id === 'than').src.size, [1, 0.6, 0.5]);
  assert.ok(only.parts.some(p => p.id === 'khoa'));
  assert.deepEqual(D.diffDocs(b, draft), { added: ['khoa'], removed: [], changed: ['than', 'dai-sat'], materials: [], params: [], clips: [] });
});

test('động tác: khoá khung hình, cắt theo độ dài, xoá theo bộ phận', () => {
  let d = D.applyOps(base(), [
    { op: 'set_clip', id: 'mo', name: 'Mở nắp', length: 30 },
    { op: 'set_key', clip: 'mo', part: 'nap', prop: 'r', f: 0, v: [0, 0, 0] },
    { op: 'set_key', clip: 'mo', part: 'nap', prop: 'r', f: 30, v: [-100, 0, 0], ease: 'out' },
    { op: 'set_key', clip: 'mo', part: 'nap', prop: 'r', f: 30, v: [-90, 0, 0], ease: 'bounce' }
  ]).doc;
  assert.deepEqual(d.clips[0].tracks[0].keys.map(k => [k.f, k.v[0], k.ease]), [[0, 0, 'smooth'], [30, -90, 'bounce']]);
  d = D.applyOps(d, [{ op: 'set_clip', id: 'mo', length: 20 }]).doc;
  assert.equal(d.clips[0].tracks[0].keys.length, 1);
  assert.equal(D.applyOps(d, [{ op: 'remove_part', part: 'nap' }]).doc.clips[0].tracks.length, 0);
});

test('đọc lại từ đĩa giữ nguyên nội dung và từ chối dữ liệu hỏng', () => {
  let d = D.applyOps(base(), [{ op: 'add_param', id: 'rong', name: 'Rộng', min: 0.5, max: 2, bind: [{ part: 'than', path: 'src.size.0' }] }, { op: 'set_clip', id: 'mo', name: 'Mở', tracks: [{ part: 'nap', prop: 'r', keys: [{ f: 0, v: [0, 0, 0] }, { f: 9, v: [1, 0, 0] }] }] }, { op: 'set_part', part: 'nap', hidden: true }, { op: 'lock_part', part: 'nap', locked: true }]).doc;
  assert.deepEqual(D.sanitizeModel(JSON.parse(JSON.stringify(d))), d);
  assert.throws(() => D.sanitizeModel({ ...d, v: 9 }));
  assert.throws(() => D.sanitizeModel({ ...d, parts: [{ id: '../x', src: { kind: 'box' } }] }));
});

test('50 bước trộn rồi lùi từng bước về đúng trạng thái cũ (ops không sửa tài liệu gốc)', () => {
  let d = base();
  const hist = [];
  for (let i = 0; i < 50; i++) {
    hist.push(JSON.stringify(d));
    const op = [{ op: 'set_part', part: 'nap', t: [i / 10, 0, 0] }, { op: 'add_part', name: 'Đinh', src: { kind: 'ico' } }, { op: 'set_material', id: 'go', roughness: (i % 10) / 10 }, { op: 'add_mod', part: 'dai-sat', mod: { type: 'twist', angle: i } }, { op: 'duplicate_part', part: 'than', mirror: 'x' }][i % 5];
    const prev = d;
    d = D.applyOps(d, [op]).doc;
    assert.equal(JSON.stringify(prev), hist[i]);
  }
  assert.notEqual(JSON.stringify(d), hist[49]);
});

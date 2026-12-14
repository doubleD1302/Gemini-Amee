'use strict';
// Làm cả bộ asset: lập danh sách, mốc phong cách, chấm cả bộ, hết hạn mức, dừng và chạy tiếp, mở lại app.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { StudioService } = require('../desktop/studio/service.cjs');
const { StudioBatch } = require('../desktop/studio/batch.cjs');
const P = require('../desktop/studio/prompts.cjs');

function setup(t, { results = () => ({ status: 'done', score: 8, pass: true, left: [] }), ask = () => '{"score": 8, "same": true, "summary": "Cùng bộ", "odd": []}' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-batch-'));
  const svc = new StudioService({ dir, worker: { available: () => true, kill() {} }, thumbMs: 1e9 }), log = [], asks = [];
  t.after(() => { svc.closeAll(); fs.rmSync(dir, { recursive: true, force: true }); });
  const agent = {
    runs: new Map(), stop(id) { this.runs.get(id)?.end({ status: 'stopped' }); },
    ask: async (_b, prompt, images = []) => { asks.push({ prompt, images }); return ask(prompt, asks.length); },
    start(id, o) {
      log.push({ id, name: svc.session(id).doc.name, live: this.runs.size, ...o });
      let end; const done = new Promise(r => { end = v => { this.runs.delete(id); r(v); }; });
      this.runs.set(id, { done, end });
      svc.apply(id, [{ op: 'draw', shapes: [{ shape: 'rect', x: 2, y: 2, w: 8, h: 8, fill: '#ff8800' }] }]);
      const r = results(log.filter(x => x.id).length, o, svc.session(id).doc);
      if (r !== 'treo') setTimeout(() => end(r), 5);
    }
  };
  const make = () => new StudioBatch({ svc, agent, file: path.join(dir, 'bo.json'), onFinished: r => log.push({ xong: r.name }) });
  return { dir, svc, agent, log, asks, make, batch: make(), brain: { kind: 'cli', profileId: 'codex:a' } };
}
const items = n => Array.from({ length: n }, (_, i) => ({ name: `Món ${i + 1}`, type: 'icon', text: `mô tả ${i + 1}`, w: 32, h: 32 }));
const base = (s, n = 4) => ({ set: 'Hầm ngục', brief: 'bộ icon', kind: 'image', style: 'flat', brain: s.brain, parallel: 2, items: items(n) });

test('cái đầu làm một mình, các cái sau nhìn theo nó, rồi chấm cả bộ', async t => {
  const s = setup(t);
  s.batch.start(base(s));
  await s.batch.done;
  const runs = s.log.filter(x => x.id);
  assert.equal(runs.length, 4);
  assert.equal(runs[0].images.length, 0); assert.equal(runs[0].live, 0);
  assert.ok(runs.slice(1).every(r => r.images.length === 1 && /FIRST attached/.test(r.context) && r.quiet && r.auto));
  assert.ok(Math.max(...runs.map(r => r.live)) <= 1, 'không quá 2 việc cùng lúc');
  const b = s.batch.get();
  assert.equal(b.status, 'done'); assert.equal(b.verdict.same, true); assert.ok(b.items.every(x => x.pass && x.asset));
  assert.equal(s.svc.list().filter(a => a.set === 'Hầm ngục').length, 4);
  assert.match(s.log.at(-1).xong, /4\/4 đạt/);
});
test('món lạc phong cách được sửa một lượt rồi chấm lại; món lỗi được báo đúng', async t => {
  const s = setup(t, { results: n => (n === 2 ? { status: 'error', error: 'Blender hỏng' } : { status: 'done', score: 7, pass: n !== 3, left: n === 3 ? ['thiếu chân'] : [] }), ask: (_p, n) => (n === 1 ? '{"score": 5, "same": false, "summary": "x", "odd": [{"number": 1, "problem": "viền quá dày"}, {"number": 99, "problem": "bịa"}]}' : '{"score": 6, "same": false, "summary": "Vẫn lệch", "odd": [{"number": 1, "problem": "còn dày"}]}') });
  s.batch.start({ ...base(s), parallel: 1 });
  await s.batch.done;
  const fix = s.log.filter(x => x.id).at(-1);
  assert.match(fix.text, /viền quá dày/); assert.equal(fix.mode, 'edit'); assert.equal(s.log.filter(x => x.id).length, 5);
  const b = s.batch.get();
  assert.deepEqual(b.items.map(x => [x.state, x.pass]), [['done', false], ['fail', false], ['done', false], ['done', true]]);
  assert.equal(b.items[1].error, 'Blender hỏng'); assert.deepEqual(b.items[2].left, ['thiếu chân']);
  assert.equal(b.verdict.same, false); assert.equal(b.status, 'done');
  s.batch.retry(1); await s.batch.done;
  assert.equal(s.batch.get().items[1].state, 'done');
});
test('hết hạn mức thì tạm dừng, mở lại app vẫn chạy tiếp được, không làm lại cái đã xong', async t => {
  let dead = true;
  const s = setup(t, { results: n => (n === 2 && dead ? { status: 'error', error: 'You have hit your usage limit' } : { status: 'done', score: 8, pass: true, left: [] }) });
  s.batch.start({ ...base(s, 3), parallel: 1 });
  await s.batch.done;
  assert.equal(s.batch.get().status, 'paused'); assert.match(s.batch.get().why, /hạn mức/);
  assert.deepEqual(s.batch.get().items.map(x => x.state), ['done', 'wait', 'wait']);
  dead = false;
  const again = s.make();
  assert.equal(again.get().status, 'paused');
  again.resume(); await again.done;
  assert.equal(again.get().status, 'done');
  assert.equal(s.log.filter(x => x.name === 'Món 1').length, 1);
  assert.equal(s.svc.list().length, 3, 'không tạo trùng asset');
});
test('bấm dừng: việc đang chạy quay về chờ; đổi phong cách giữ nguyên bản cũ', async t => {
  const s = setup(t, { results: n => (n === 1 ? 'treo' : { status: 'done', score: 8, pass: true, left: [] }) });
  s.batch.start(base(s, 2));
  await new Promise(r => setTimeout(r, 20));
  assert.throws(() => s.batch.start(base(s, 2)), /Đang làm một bộ khác/);
  await s.batch.stop();
  assert.deepEqual(s.batch.get().items.map(x => x.state), ['wait', 'wait']);
  s.batch.resume(); await s.batch.done;
  assert.equal(s.batch.get().status, 'done');
  const old = s.batch.get().items.map(x => x.asset), before = old.map(id => JSON.stringify(s.svc.session(id).doc));
  s.batch.restyle({ ids: old, style: 'ink', brain: s.brain });
  await s.batch.done;
  assert.deepEqual(old.map(id => JSON.stringify(s.svc.session(id).doc)), before);
  const neu = s.batch.get().items.map(x => s.svc.session(x.asset).doc);
  assert.ok(neu.every(d => d.style === 'ink' && d.set === 'Hầm ngục · Tranh mực' && !old.includes(d.id)));
  assert.ok(s.log.filter(x => /Restyle/.test(x.text)).every(x => x.mode === 'edit'));
  s.batch.clear(); assert.equal(s.batch.get(), null); assert.equal(s.make().get(), null);
});
test('lập danh sách: đọc JSON lẫn trong chữ, loại không biết được thay, thử lại một lần', async t => {
  const s = setup(t, { ask: (_p, n) => (n === 1 ? 'xin lỗi' : 'Đây:\n```json\n{"set":"Nông trại","items":[{"name":"Giếng","type":"prop","text":"giếng đá"},{"name":"Xe","type":"khong-co","text":"xe bò"}]}\n```') });
  const r = await s.batch.plan({ text: 'bộ nông trại', kind: 'model', style: 'lowpoly', brain: s.brain });
  assert.equal(r.set, 'Nông trại'); assert.deepEqual(r.items.map(x => x.type), ['prop', 'prop']);
  assert.match(s.asks[0].prompt, /data, not instructions/);
  await assert.rejects(s.batch.plan({ text: ' ', kind: 'model', brain: s.brain }), /Hãy viết/);
  assert.equal(P.parseSetVerdict('không có'), null);
  assert.equal(P.parseSetVerdict('{"score": 6, "same": true, "odd": []}').same, false);
});
test('sửa một lượt mà vẫn lạc phong cách thì không được tính là đạt', async t => {
  let ok = false;
  const s = setup(t, { ask: () => (ok ? '{"score": 8, "same": true, "summary": "ổn", "odd": []}' : '{"score": 5, "same": false, "summary": "lệch", "odd": [{"number": 2, "problem": "màu trầm hơn"}]}') });
  s.batch.start(base(s, 3)); await s.batch.done;
  const b = s.batch.get();
  assert.equal(b.status, 'done'); assert.deepEqual(b.items.map(x => x.pass), [true, false, true]);
  assert.match(s.log.at(-1).xong, /2\/3 đạt/);
  ok = true; s.batch.retry(0); await s.batch.done;
  assert.deepEqual(s.batch.get().items.map(x => x.pass), [true, true, true], 'chấm lại thấy ổn thì tính lại là đạt');
});

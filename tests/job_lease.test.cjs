'use strict';
// Lỗi thấy khi chạy thật trên Gemini Web (2026-12-09): một tab Gemini nằm nền nhận job, bị Chrome đóng băng, bridge giao lại
// job cho tab khác; tab cũ tỉnh lại vẫn xử lý job cũ và báo kết quả. Mỗi lượt giao giờ có mã thuê (lease); kết quả sai mã bị bỏ qua.
// Thêm: đèn kết nối không được tắt khi Gemini trả lời lâu (extension ngừng long-poll nhưng vẫn POST /v1/result).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { Bridge } = require('../desktop/bridge.cjs');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

async function harness(opts) {
  const bridge = new Bridge(opts); await bridge.start();
  const { url, token } = bridge.info();
  async function call(route, method = 'GET', body, headers = {}) {
    const r = await fetch(url + route, { method, headers: { Authorization: `Bearer ${token}`, ...headers }, ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });
    return { status: r.status, data: await r.json() };
  }
  return { bridge, call };
}

test('every dispatch carries a fresh lease; the lease never leaks into public job events', async () => {
  const { bridge, call } = await harness();
  const events = []; bridge.on('job', j => events.push(j));
  try {
    const j = bridge.enqueue('q', 'p', []);
    const first = (await call('/v1/next')).data.job;
    assert.match(first.lease, /^[0-9a-f]{16}$/);
    assert.equal(bridge.getJob(j.id).lease, first.lease);
    assert(events.every(e => e.lease === undefined), 'lease is a capability for posting results; it is not broadcast');
    // giao lại (watchdog/requeue) ⇒ mã mới, mã cũ hết hiệu lực ngay khi job quay về hàng đợi
    bridge.setJob(bridge.getJob(j.id), { status: 'queued' });
    assert.equal(bridge.getJob(j.id).lease, '');
    const second = (await call('/v1/next')).data.job;
    assert.notEqual(second.lease, first.lease);
  } finally { await bridge.stop(); }
});

test('REGRESSION: a frozen tab that wakes up after its job was re-dispatched cannot claim, stream or finish that job', async () => {
  const { bridge, call } = await harness();
  try {
    const j = bridge.enqueue('q', 'p', []);
    const stale = (await call('/v1/next')).data.job;           // tab A nhận rồi bị đóng băng
    bridge.setJob(bridge.getJob(j.id), { status: 'queued' });  // watchdog giao lại
    const fresh = (await call('/v1/next')).data.job;           // tab B nhận
    // tab A tỉnh lại: hỏi trước khi điền prompt → bị bảo dừng, trạng thái job không đổi
    const claimA = await call('/v1/result', 'POST', { id: j.id, lease: stale.lease, status: 'claim', text: '' });
    assert.equal(claimA.data.stale, true);
    assert.equal(bridge.getJob(j.id).status, 'dispatched');
    // tab B được phép
    const claimB = await call('/v1/result', 'POST', { id: j.id, lease: fresh.lease, status: 'claim', text: '' });
    assert.equal(claimB.status, 200); assert.equal(claimB.data.stale, undefined);
    assert.equal(bridge.getJob(j.id).status, 'dispatched', 'claim does not change the job status (watchdog still applies)');
    // kết quả muộn của tab A bị bỏ qua, kể cả "navigating" (không được đẩy job của tab B về hàng đợi)
    for (const body of [{ status: 'streaming', text: 'old' }, { status: 'final', text: 'OLD ANSWER' }, { status: 'error', text: 'x', code: 'navigating' }]) {
      const r = await call('/v1/result', 'POST', { id: j.id, lease: stale.lease, ...body });
      assert.equal(r.data.stale, true, body.status);
    }
    assert.equal(bridge.getJob(j.id).status, 'dispatched');
    assert.equal(bridge.getJob(j.id).answer, '');
    // tab B hoàn tất bình thường
    await call('/v1/result', 'POST', { id: j.id, lease: fresh.lease, status: 'final', text: 'NEW ANSWER' });
    assert.equal(bridge.getJob(j.id).answer, 'NEW ANSWER');
    // tệp gửi với mã cũ bị từ chối
    bridge.onReceiveFile = async () => ({ id: 'f', name: 'a.png', mime: 'image/png', size: 1, kind: 'image' });
    const file = await call(`/v1/file?job=${j.id}&kind=image&name=a.png&lease=${stale.lease}`, 'POST', 'x');
    assert.equal(file.status, 409);
  } finally { await bridge.stop(); }
});

test('claim on a cancelled job tells the tab to stop; an old extension without a lease still works as before', async () => {
  const { bridge, call } = await harness();
  try {
    const a = bridge.enqueue('q', 'p', []);
    const ja = (await call('/v1/next')).data.job;
    bridge.cancel(a.id);
    assert.equal((await call('/v1/result', 'POST', { id: a.id, lease: ja.lease, status: 'claim', text: '' })).data.cancelled, true);
    const b = bridge.enqueue('q', 'p', []);
    await call('/v1/next');
    await call('/v1/result', 'POST', { id: b.id, status: 'final', text: 'from old extension' });
    assert.equal(bridge.getJob(b.id).answer, 'from old extension');
  } finally { await bridge.stop(); }
});

test('REGRESSION: the connection indicator stays on while Gemini writes a long answer (results keep the tab "seen")', async () => {
  const { bridge, call } = await harness({ connectGraceMs: 200 });
  const ext = { 'X-GPS-Extension-Version': '0.12.1', 'X-GPS-Protocol': '3' };
  try {
    const j = bridge.enqueue('q', 'p', []);
    await call('/v1/next', 'GET', undefined, ext);
    assert.equal(bridge.isConnected(), true);
    // extension ngừng long-poll khi đang có job; chỉ còn các lần báo stream
    for (let i = 0; i < 4; i++) {
      await new Promise(r => setTimeout(r, 120));
      await call('/v1/result', 'POST', { id: j.id, status: 'streaming', text: 'x'.repeat(i + 1) }, ext);
      assert.equal(bridge.isConnected(), true, `still connected after ${(i + 1) * 120}ms of streaming`);
    }
    await new Promise(r => setTimeout(r, 260));
    assert.equal(bridge.isConnected(), false, 'silence beyond the grace period still means disconnected');
  } finally { await bridge.stop(); }
});

test('extension sends the lease with every report and file, claims before typing the prompt and stops when told the job is stale', () => {
  const content = read('extension/content.js'), bg = read('extension/background.js');
  assert.match(content, /lease: typeof job\.lease === 'string' \? job\.lease : ''/);
  assert.match(content, /type: 'GPS_REPORT', id: active\.id, \.\.\.\(active\.lease \? \{ lease: active\.lease \} : \{\}\)/);
  assert.match(content, /type: 'GPS_FILE', id: jobId, lease: active\?\.lease/);
  const proc = content.slice(content.indexOf('async function processJob('), content.indexOf('async function capture('));
  const claimAt = proc.indexOf("await report('claim', '')"), typeAt = proc.indexOf('insertPrompt(job.prompt)');
  assert(claimAt > 0 && typeAt > claimAt, 'claim happens before the prompt is typed');
  assert.match(proc.slice(claimAt, typeAt), /if \(!active\) return;/);
  assert.match(content, /if \(result\?\.data\?\.stale\) \{\s*active = null;/);
  // các khối trả lời có sẵn trước khi gửi không bao giờ được coi là câu trả lời mới
  assert.match(content, /preSendEls = new WeakSet\(before\)/);
  assert.match(content, /return preSendEls\.has\(last\) \? null : last;/);
  // background chuyển tiếp "claim" + mã thuê đã làm sạch
  assert.match(bg, /\['claim','sent','streaming','final','error'\]/);
  assert.match(bg, /function cleanLease\(v\)/);
  assert.match(bg, /\.\.\.\(lease\?\{lease\}:\{\}\)/);
  assert.match(bg, /if \(lease\) qs\.set\('lease', lease\);/);
});

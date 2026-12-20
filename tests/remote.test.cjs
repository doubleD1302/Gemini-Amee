'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { RemoteServer, loadOrCreateToken, saveToken, newToken, lanAddresses, liteAgent, CSP } = require('../desktop/remote.cjs');
const { SettingsStore } = require('../desktop/settings.cjs');

const UI_DIR = path.join(__dirname, '..', 'desktop', 'remote-ui');

function fakeController() {
  const calls = [];
  const rec = name => async (...args) => { calls.push([name, ...args]); return { ok: name }; };
  return {
    calls,
    state: rec('state'), agent: rec('agent'), agentStart: rec('agentStart'), agentReply: rec('agentReply'),
    agentApprove: rec('agentApprove'), agentCancel: rec('agentCancel'), cli: rec('cli'), cliSend: rec('cliSend'),
    cliCancel: rec('cliCancel'), cliReset: rec('cliReset'), cliModels: rec('cliModels'), cliQuota: rec('cliQuota')
  };
}

async function withServer(fn) {
  const controller = fakeController();
  const token = newToken();
  const srv = new RemoteServer({ token, port: 0, host: '127.0.0.1', uiDir: UI_DIR, controller });
  await srv.start();
  const port = srv.server.address().port;
  try { await fn({ srv, controller, token, port, base: `http://127.0.0.1:${port}` }); }
  finally { await srv.stop(); }
}

function req(base, route, { method = 'GET', token, body, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  return fetch(base + route, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
}

test('remote: trang tĩnh không cần mã, có CSP và chặn khung', async () => {
  await withServer(async ({ base }) => {
    for (const route of ['/', '/app.js', '/app.css', '/manifest.webmanifest', '/icon.svg']) {
      const r = await req(base, route);
      assert.equal(r.status, 200, route);
      assert.equal(r.headers.get('content-security-policy'), CSP);
      assert.equal(r.headers.get('x-frame-options'), 'DENY');
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
      await r.arrayBuffer();
    }
    assert.match(CSP, /script-src 'self'/);
    assert.doesNotMatch(CSP, /unsafe-inline|unsafe-eval/);
    const html = await (await req(base, '/')).text();
    assert.doesNotMatch(html, /<script>(?!<\/script>)/, 'không có script inline');
    const r404 = await req(base, '/../main.cjs');
    assert.equal(r404.status, 404);
  });
});

test('remote: /api cần đúng mã; sai nhiều lần thì bị khoá', async () => {
  await withServer(async ({ base, token, controller }) => {
    assert.equal((await req(base, '/api/state')).status, 401);
    assert.equal((await req(base, '/api/state', { token: token + 'x' })).status, 401);
    const ok = await req(base, '/api/state', { token });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { ok: 'state' });
    for (let i = 0; i < 10; i++) await (await req(base, '/api/state', { token: 'sai' })).arrayBuffer();
    const locked = await req(base, '/api/state', { token });
    assert.equal(locked.status, 429, 'đã khoá thì cả mã đúng cũng bị từ chối');
    assert.equal(controller.calls.filter(c => c[0] === 'state').length, 1);
  });
});

test('remote: route gọi controller với tham số đã kiểm tra', async () => {
  await withServer(async ({ base, token, controller }) => {
    const post = (route, body) => req(base, route, { method: 'POST', token, body });
    assert.equal((await post('/api/agent/main/start', { text: 'làm việc A' })).status, 200);
    assert.equal((await post('/api/agent/s2/reply', { text: 42 })).status, 200);
    assert.equal((await post('/api/agent/s2/reply', { text: 'Tối', replyTo: 's42' })).status, 200);
    assert.equal((await post('/api/agent/main/cancel', {})).status, 200);
    assert.equal((await post('/api/agent/main/approve', { id: 'p1', decision: 'approve_all_edits' })).status, 400);
    assert.equal((await post('/api/agent/main/approve', { decision: 'approve' })).status, 400);
    assert.equal((await post('/api/agent/main/approve', { id: 'p1', decision: 'reject', reason: 'không' })).status, 200);
    assert.equal((await post('/api/agent/..%2Fx/start', { text: 'a' })).status, 400);
    assert.equal((await post('/api/cli/cli1/send', { prompt: 'sửa lỗi', profileId: 'codex:dev', speed: 'yes', newThread: true })).status, 200);
    assert.equal((await post('/api/cli/cli1/send', { prompt: 'Tối', profileId: 'codex:dev', replyTo: 'ci2' })).status, 200);
    assert.equal((await post('/api/cli/cli1/cancel', {})).status, 200);
    assert.equal((await post('/api/cli/cli1/reset', {})).status, 200);
    assert.equal((await req(base, '/api/cli-profile/codex%3Adev/models', { token })).status, 200);
    assert.equal((await req(base, '/api/cli-profile/agy%3Aaccount1/quota?refresh=1', { token })).status, 200);
    assert.equal((await req(base, '/api/cli-profile/opencode%3Adefault/quota', { token })).status, 200, 'profile OpenCode');
    assert.equal((await req(base, '/api/cli-profile/evil%3A..%2F/quota', { token })).status, 404);
    assert.equal((await post('/api/settings', { remoteEnabled: false })).status, 404, 'không đổi cài đặt từ xa');
    const bad = await req(base, '/api/agent/main/start', { method: 'POST', token, body: undefined, headers: { 'Content-Type': 'application/json' } });
    assert.equal(bad.status, 200, 'thân rỗng = {}');
    const big = await fetch(base + '/api/agent/main/start', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: 'x'.repeat(210_000) });
    assert.equal(big.status, 413);

    const byName = n => controller.calls.filter(c => c[0] === n);
    assert.deepEqual(byName('agentStart')[0], ['agentStart', 'main', 'làm việc A']);
    assert.deepEqual(byName('agentReply')[0], ['agentReply', 's2', ''], 'text không phải chuỗi ⇒ rỗng');
    assert.deepEqual(byName('agentReply')[1], ['agentReply', 's2', 'Tối', 's42']);
    assert.equal(byName('cliSend')[1][3].replyTo, 'ci2');
    assert.deepEqual(byName('agentApprove'), [['agentApprove', 'main', 'p1', 'reject', 'không']]);
    assert.deepEqual(byName('cliSend')[0], ['cliSend', 'cli1', 'sửa lỗi', { profileId: 'codex:dev', model: '', effort: '', speed: false, newThread: true }]);
    assert.deepEqual(byName('cliModels')[0], ['cliModels', 'codex:dev']);
    assert.deepEqual(byName('cliQuota')[0], ['cliQuota', 'agy:account1', true]);
    assert.deepEqual(byName('cliQuota')[1], ['cliQuota', 'opencode:default', false]);
  });
});

test('remote: POST từ nguồn khác bị chặn', async () => {
  await withServer(async ({ base, token, port }) => {
    const r = await req(base, '/api/agent/main/cancel', { method: 'POST', token, body: {}, headers: { Origin: 'http://evil.example' } });
    assert.equal(r.status, 403);
    const same = await req(base, '/api/agent/main/cancel', { method: 'POST', token, body: {}, headers: { Origin: `http://127.0.0.1:${port}` } });
    assert.equal(same.status, 200);
  });
});

function openStream(port, token) {
  return new Promise((resolve, reject) => {
    const r = http.get({ host: '127.0.0.1', port, path: '/api/events', headers: { Authorization: `Bearer ${token}` } }, res => {
      const events = []; let buf = '';
      const waiters = [];
      res.setEncoding('utf8');
      res.on('data', chunk => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          if (block.startsWith('data: ')) events.push(JSON.parse(block.slice(6)));
          for (const w of waiters.splice(0)) w();
        }
      });
      const ended = new Promise(done => res.on('end', done).on('close', done));
      resolve({ res, events, ended, req: r, next: () => new Promise(done => waiters.push(done)) });
    });
    r.on('error', reject);
  });
}

test('remote: luồng sự kiện nhận broadcast; đổi mã thì ngắt', async () => {
  await withServer(async ({ srv, port, token }) => {
    const s = await openStream(port, token);
    while (!s.events.length) await s.next();
    assert.equal(s.events[0].type, 'hello');
    assert.equal(srv.streams.size, 1);
    srv.broadcast('cli', { id: 'cli1', status: 'running' });
    while (s.events.length < 2) await s.next();
    assert.deepEqual(s.events[1], { type: 'cli', payload: { id: 'cli1', status: 'running' } });
    srv.setToken(newToken());
    await s.ended;
    assert.equal(srv.streams.size, 0);
    assert.equal((await req(`http://127.0.0.1:${port}`, '/api/state', { token })).status, 401, 'mã cũ hết hiệu lực');
  });
});

test('remote: liteAgent rút gọn và chỉ gửi yêu cầu duyệt của agent', () => {
  const steps = Array.from({ length: 80 }, (_, i) => ({ id: `s${i}`, type: 'tool', label: 'x', output: 'o'.repeat(5000) }));
  const lite = liteAgent({
    id: 'r1', goal: 'g', status: 'awaiting', turn: 3, maxTurns: 25, liveText: 'l'.repeat(9000), steps,
    pending: [{ id: 'p1', source: 'agent', tool: 'run_command', kind: 'exec', diff: 'd'.repeat(20_000) }, { id: 'p2', source: 'extension', tool: 'write_file' }],
    plan: { items: [{ text: 'a', status: 'done' }] }, policy: { autoEdits: true }, systemPrompt: 'BÍ MẬT'
  }, 'main');
  assert.equal(lite.sessionId, 'main');
  assert.equal(lite.steps.length, 60);
  assert.equal(lite.steps[0].id, 's20');
  assert.ok(lite.steps[0].output.length < 1600);
  assert.ok(lite.liveText.length < 6100);
  assert.deepEqual(lite.pending.map(p => p.id), ['p1']);
  assert.ok(lite.pending[0].diff.length < 12_100);
  assert.equal(JSON.stringify(lite).includes('BÍ MẬT'), false);
  assert.equal(liteAgent(null, 'main'), null);
});

test('remote: lanAddresses bỏ nội bộ/IPv6/link-local và ưu tiên 192.168', () => {
  const list = lanAddresses({
    lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    vpn: [{ family: 'IPv4', address: '100.64.1.2', internal: false }],
    eth: [{ family: 4, address: '10.0.0.5', internal: false }, { family: 'IPv6', address: 'fe80::1', internal: false }],
    wifi: [{ family: 'IPv4', address: '192.168.1.23', internal: false }],
    apipa: [{ family: 'IPv4', address: '169.254.3.4', internal: false }]
  });
  assert.deepEqual(list.map(x => x.address), ['192.168.1.23', '10.0.0.5', '100.64.1.2']);
});

test('remote: mã ghép nối lưu bền, file hỏng thì tạo mới', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gps-remote-'));
  try {
    const file = path.join(dir, 'remote-state.json');
    const t1 = loadOrCreateToken(file);
    assert.match(t1, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(loadOrCreateToken(file), t1);
    const t2 = saveToken(file, newToken());
    assert.notEqual(t2, t1);
    assert.equal(loadOrCreateToken(file), t2);
    fs.writeFileSync(file, '{"token":"ngắn"}');
    const t3 = loadOrCreateToken(file);
    assert.notEqual(t3, 'ngắn');
    assert.match(t3, /^[A-Za-z0-9_-]{43}$/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('remote: cài đặt — tắt mặc định, cổng được kẹp', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gps-remote-set-'));
  try {
    const store = new SettingsStore(path.join(dir, 'settings.json'));
    const s = store.get();
    assert.equal(s.remoteEnabled, false);
    assert.equal(s.remotePort, 47823);
    assert.throws(() => store.set({ remotePort: 80 }), /1\.025/);
    assert.throws(() => store.set({ remoteEnabled: 'yes' }), /bật\/tắt/);
    store.set({ remoteEnabled: true, remotePort: 50000 });
    assert.equal(store.get().remoteEnabled, true);
    assert.equal(store.get().remotePort, 50000);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('remote: giao diện điện thoại chỉ dùng textContent, không innerHTML', () => {
  const js = fs.readFileSync(path.join(UI_DIR, 'app.js'), 'utf8');
  assert.doesNotMatch(js, /\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML\(|document\.write|\beval\(|new Function/);
  assert.match(js, /Authorization/);
  assert.match(js, /#k=|k=/);
});

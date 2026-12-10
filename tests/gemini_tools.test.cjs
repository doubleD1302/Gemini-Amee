'use strict';
// Menu "+" công cụ Gemini + tệp Gemini tạo ra. Phần DOM chạy trên ẢNH CHỤP THẬT (tests/fixtures/gemini-tools-menu-2026-12.json).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const S = require('../extension/selectors.js');
const { Bridge, normalizeTool, TOOL_IDS } = require('../desktop/bridge.cjs');
const { ReceivedStore, sniff, cleanName } = require('../desktop/received.cjs');
const { documentFrom, build } = require('./helpers/minidom.cjs');
const fx = require('./fixtures/gemini-tools-menu-2026-12.json');

const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

// ---------- selectors trên menu thật ----------
test('tools button is the "+" menu button, never the model/mode picker', () => {
  const doc = documentFrom(fx.modeButton, fx.button);
  const btn = S.findToolsButton(doc);
  assert.ok(btn, 'phải tìm thấy nút công cụ');
  assert.equal(btn.el.getAttribute('aria-label'), 'Nội dung tải lên và công cụ');
  assert.equal(S.findToolsButton(documentFrom(fx.modeButton)), null, 'không bao giờ lấy nút chọn model');
});

test('main menu: every tool and upload target matches its real item', () => {
  const items = S.findToolMenuItems(documentFrom(fx.button, fx.menu, fx.toolsSubmenu, fx.uploadSubmenu));
  assert.ok(items.length >= 10);
  for (const id of ['search', 'image', 'video', 'music', 'canvas', 'deep_research', 'guided']) {
    const hit = S.matchToolOption(items, id);
    assert.ok(hit, `thiếu công cụ ${id}`);
  }
  assert.match(S.matchToolOption(items, 'image').label, /Tạo hình ảnh/);
  assert.match(S.matchToolOption(items, 'deep_research').label, /Deep Research/);
  assert.equal(S.matchToolOption(items, 'music').inSubmenu, true);
  for (const t of ['drive', 'photos', 'notebook', 'code']) assert.ok(S.matchUploadOption(items, t), `thiếu nguồn tải lên ${t}`);
  assert.equal(S.matchToolOption(items, 'not-a-tool'), null);
  const parents = items.filter(i => i.submenu === 'tools' || i.submenu === 'uploads').map(i => i.submenu).sort();
  assert.deepEqual(parents, ['tools', 'uploads']);
});

test('selected-tool chip: label without "Bỏ chọn", matches only its tool', () => {
  const chips = S.findToolChips(documentFrom(fx.chip));
  assert.equal(chips.length, 1);
  assert.equal(chips[0].label, 'Hình ảnh');
  assert.equal(S.chipMatchesTool('Hình ảnh', 'image'), true);
  assert.equal(S.chipMatchesTool('Hình ảnh', 'video'), false);
  assert.deepEqual(S.findToolChips(documentFrom(fx.button)), []);
});

test('personal intelligence toggle reads aria-checked', () => {
  const t = S.findPersonalToggle(documentFrom(fx.toolsSubmenu));
  assert.ok(t);
  assert.equal(t.checked, true);
  assert.equal(S.findPersonalToggle(documentFrom(fx.menu)), null);
});

test('response media: real GIF response yields one blob image, action buttons ignored', () => {
  const doc = documentFrom(fx.gifResponse);
  const resp = doc.querySelector('model-response');
  const media = S.findResponseMedia(resp).map(m => [m.kind, m.url, m.name]);
  assert.deepEqual(media, [['image', 'blob:https://gemini.google.com/REDACTED', 'gemini.gif']]);
});

test('response media: only https/blob URLs, avatars/sources/user query skipped, at most 8', () => {
  const resp = build(['model-response', {},
    ['user-query', {}, ['generated-image', {}, ['img', { src: 'https://lh3.googleusercontent.com/u' }]]],
    ['div', { class: 'sources' }, ['generated-image', {}, ['img', { src: 'https://lh3.googleusercontent.com/s' }]]],
    ['generated-image', {}, ['img', { src: 'javascript:alert(1)' }]],
    ['generated-image', {}, ['img', { src: 'data:image/png;base64,AAAA' }]],
    ...Array.from({ length: 10 }, (_, i) => ['generated-image', {}, ['img', { src: `https://lh3.googleusercontent.com/img${i}` }]])
  ]);
  const media = S.findResponseMedia(resp);
  assert.equal(media.length, 8);
  assert.ok(media.every(m => /^https:\/\/lh3\.googleusercontent\.com\/img\d$/.test(m.url)));
  assert.ok(media.every(m => m.kind === 'image'));
});

test('response media: real generated image (2026-12-11) yields one blob image and nothing pending', () => {
  const imgFx = require('./fixtures/gemini-image-response-2026-12-11.json');
  const resp = documentFrom(imgFx.loaded).querySelector('model-response');
  const media = S.findResponseMedia(resp).map(m => [m.kind, m.url]);
  assert.deepEqual(media, [['image', 'blob:https://gemini.google.com/REDACTED']], 'nút tải xuống/menu không bị lấy nhầm');
  assert.deepEqual(S.findPendingMedia(resp), [], 'div.loader còn sót lại sau khi tải xong không làm chờ mãi');
});

test('pending media: Gemini media frames without media yet are reported per kind, regardless of tool', () => {
  const loading = build(['model-response', {},
    ['message-content', {}, ['p', {}, 'Here is your apple'],
      ['generated-image', {}, ['div', { class: 'loader' }]],
      ['generated-video', {}, ['div', { class: 'loader' }]],
      ['generated-music', {}]]]);
  assert.deepEqual(S.findPendingMedia(loading), ['image', 'video', 'music']);
  assert.deepEqual(S.findResponseMedia(loading), []);
  // Ảnh chưa có src vẫn là đang tạo; khung lồng nhau chỉ tính một lần; khung trong câu hỏi người dùng bị bỏ qua.
  const nested = build(['model-response', {},
    ['user-query', {}, ['generated-image', {}]],
    ['generated-image', {}, ['single-image', {}, ['generated-image', {}, ['img', { class: 'image' }]]]]]);
  assert.deepEqual(S.findPendingMedia(nested), ['image']);
  const done = build(['model-response', {}, ['generated-image', {}, ['div', { class: 'loader' }], ['img', { src: 'blob:https://gemini.google.com/x' }]]]);
  assert.deepEqual(S.findPendingMedia(done), []);
  assert.deepEqual(S.findPendingMedia(null), []);
});

test('content.js: pending media is awaited without a tool, and revoked blob: images fall back to the rendered pixels', () => {
  const src = read('extension/content.js');
  const capture = src.slice(src.indexOf('async function captureOnce'), src.indexOf('function userQueries'));
  assert.match(capture, /S\.findPendingMedia\(/, 'chờ khung media đang tạo cả khi không bật công cụ');
  assert.match(capture, /mediaExpired/, 'thời gian chờ media có hạn');
  assert.match(capture, /code: 'media_timeout'/);
  assert.match(src, /async function blobUrlBytes[\s\S]*?imageElementBytes\(m\.el\)/, 'blob: bị thu hồi ⇒ chụp ảnh đang hiển thị');
  assert.match(src, /canvas\.toBlob\(resolve, 'image\/png'\)/);
});

test('docs/diagnose-gemini-dom.js and selectors export the new tool helpers', () => {
  for (const fn of ['findToolsButton', 'findToolMenuItems', 'matchToolOption', 'matchUploadOption', 'findToolChips', 'chipMatchesTool', 'findPersonalToggle', 'findResponseMedia', 'findPendingMedia']) {
    assert.equal(typeof S[fn], 'function', fn);
  }
});

// ---------- content script / background: thứ tự & giới hạn ----------
test('content.js: tool is switched before the prompt is inserted and media is uploaded before the final report', () => {
  const src = read('extension/content.js');
  const job = src.slice(src.indexOf('async function processJob'));
  const iTool = job.indexOf('ensureTool(');
  const iInsert = job.indexOf('insertPrompt(');
  assert.ok(iTool > 0 && iInsert > 0 && iTool < iInsert, 'ensureTool phải chạy trước insertPrompt');
  const iUpload = src.indexOf('await uploadMedia(');
  const iFinal = src.indexOf("report('final'", iUpload);
  assert.ok(iUpload > 0 && iFinal > iUpload, 'tệp phải được gửi trước khi báo final');
  assert.match(src, /MEDIA_WAIT_MS\s*=\s*\{[^}]*image:\s*\d+[^}]*video:\s*\d+/);
  assert.match(src, /tool_unavailable/);
});

test('background.js: media fetched only from Google content hosts, cookies only there, size capped', () => {
  const src = read('extension/background.js');
  assert.match(src, /MEDIA_HOST_RE\s*=\s*\/\(\^\|\\\.\)\(googleusercontent\\\.com\|ggpht\\\.com\)\$\/i/);
  assert.match(src, /for \(const credentials of \['omit', 'include'\]\)/, 'thử không cookie trước');
  assert.match(src, /MAX_FILE_BYTES\s*=\s*64\s*\*\s*1024\s*\*\s*1024/);
  assert.match(src, /'GPS_FILE'/);
  const manifest = JSON.parse(read('extension/manifest.json'));
  assert.ok(manifest.host_permissions.includes('https://*.googleusercontent.com/*'));
  assert.ok(!manifest.host_permissions.some(h => /<all_urls>|^\*:\/\/\*\/\*$|^https:\/\/\*\/\*$/.test(h)), 'không xin quyền mọi trang');
});

// ---------- ReceivedStore ----------
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(32)]);
const PDF = Buffer.from('%PDF-1.7\n%\xe2\xe3\n1 0 obj\n', 'latin1');

test('sniff: type comes from magic bytes, not from the name', () => {
  assert.equal(sniff(PNG, 'x.exe').kind, 'image');
  assert.equal(sniff(PNG, 'x.exe').ext, 'png');
  assert.equal(sniff(MP4, 'clip').kind, 'video');
  assert.equal(sniff(PDF, 'report.png').ext, 'pdf');
  assert.equal(sniff(Buffer.from('MZ\x90\x00binary\x00\x00'), 'setup.exe'), null);
  assert.equal(sniff(Buffer.from('<script>alert(1)</script>'), 'a.html'), null);
  assert.equal(sniff(Buffer.from('# Ghi chú\nxin chào'), 'notes.md').ext, 'md');
  assert.equal(sniff(Buffer.from([0x61, 0x00, 0x62]), 'a.txt'), null, 'văn bản có NUL bị từ chối');
});

test('cleanName: no paths, no reserved names, real extension forced', () => {
  assert.equal(cleanName('..\\..\\Windows\\evil.png', 'png'), 'evil.png');
  assert.equal(cleanName('a/b/c.exe', 'pdf'), 'c.pdf');
  assert.ok(!/^con\./i.test(cleanName('CON.png', 'png')));
  assert.ok(cleanName('x'.repeat(300) + '.png', 'png').length <= 80);
  assert.match(cleanName('', 'jpg'), /\.jpg$/);
});

test('ReceivedStore saves outside any project, validates ids and refuses unknown types', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gps-recv-'));
  try {
    const store = new ReceivedStore(path.join(dir, 'received'), { maxBytes: 1024 });
    const meta = store.save({ name: 'gemini.png', data: PNG });
    assert.match(meta.id, /^[0-9a-f]{16}$/);
    assert.deepEqual(Object.keys(meta).sort(), ['id', 'kind', 'mime', 'name', 'size']);
    assert.equal(meta.kind, 'image');
    const got = store.get(meta.id);
    assert.ok(got.path.startsWith(path.join(dir, 'received')));
    assert.deepEqual(store.read(meta.id).data, PNG);
    for (const bad of ['../etc', '..', 'ABCDEF0123456789', '', null, 'a'.repeat(16)]) assert.equal(store.get(bad), null);
    assert.throws(() => store.save({ name: 'a.exe', data: Buffer.from('MZ\x90\x00\x00\x00') }), e => e.status === 415);
    assert.throws(() => store.save({ name: 'big.png', data: Buffer.concat([PNG, Buffer.alloc(2048)]) }), e => e.status === 413);
    assert.throws(() => store.save({ name: 'empty.png', data: Buffer.alloc(0) }), e => e.status === 400);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('ReceivedStore: received files are temporary, purged after 24h, and only Saved ones are kept', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gps-recv-'));
  try {
    let clock = Date.now();
    const H = 3600 * 1000;
    const keptDir = path.join(dir, 'received'), tempDir = path.join(dir, 'media-temp');
    const store = new ReceivedStore(keptDir, { tempDir, now: () => clock });
    const a = store.save({ name: 'a.png', data: PNG });
    const b = store.save({ name: 'b.png', data: PNG });
    // Nhận về ⇒ thư mục tạm, có hạn 24 giờ.
    assert.ok(store.get(a.id).path.startsWith(tempDir));
    assert.equal(fs.existsSync(path.join(keptDir, a.id)), false);
    const ia = store.info(a.id);
    assert.equal(ia.kept, false);
    assert.ok(Math.abs(ia.expiresAt - (clock + 24 * H)) < 5000);
    assert.equal('path' in ia, false, 'info không lộ đường dẫn');
    // Lưu ⇒ chuyển sang thư mục giữ lâu dài, không còn hạn.
    const kept = store.keep(a.id);
    assert.equal(kept.kept, true);
    assert.equal(kept.expiresAt, null);
    assert.ok(kept.path.startsWith(keptDir));
    assert.equal(fs.existsSync(path.join(tempDir, a.id)), false);
    assert.deepEqual(store.read(a.id).data, PNG);
    assert.equal(store.keep(a.id).kept, true, 'Lưu lần nữa vẫn ổn');
    // Chưa tới 24 giờ: dọn không xoá gì.
    clock += 23 * H;
    assert.equal(store.purge(), 0);
    assert.ok(store.get(b.id));
    // Quá 24 giờ: tệp tạm coi như đã xoá ngay cả trước lượt dọn, rồi bị dọn khỏi đĩa; tệp đã Lưu còn nguyên.
    clock += 2 * H;
    assert.equal(store.get(b.id), null);
    assert.equal(store.info(b.id), null);
    assert.equal(store.keep(b.id), null, 'không giữ được tệp đã hết hạn');
    assert.equal(store.purge(), 1);
    assert.equal(fs.existsSync(path.join(tempDir, b.id)), false);
    assert.deepEqual(store.read(a.id).data, PNG);
    clock += 1000 * H;
    store.purge();
    assert.ok(store.get(a.id), 'tệp đã Lưu không bao giờ tự xoá');
    // Tệp nhận về trước khi có thư mục tạm (nằm thẳng trong received) được coi là đã lưu.
    const legacyId = '0123456789abcdef';
    fs.mkdirSync(path.join(keptDir, legacyId));
    fs.writeFileSync(path.join(keptDir, legacyId, 'old.png'), PNG);
    assert.equal(store.info(legacyId).kept, true);
    // Dọn không đi theo liên kết ra ngoài thư mục tạm.
    const outside = path.join(dir, 'outside');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'keep.png'), PNG);
    try { fs.symlinkSync(outside, path.join(tempDir, 'fedcba9876543210'), 'junction'); } catch { /* không tạo được liên kết: bỏ phần này */ }
    store.purge();
    assert.ok(fs.existsSync(path.join(outside, 'keep.png')), 'không xoá dữ liệu ngoài thư mục tạm');
    assert.equal(store.get('fedcba9876543210'), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- Bridge: tool/personal, /v1/file, /v1/ui ----------
async function harness(opts) {
  const bridge = new Bridge(opts); await bridge.start();
  const { url, token } = bridge.info();
  const auth = { Authorization: `Bearer ${token}` };
  const call = async (route, method = 'GET', body) => {
    const r = await fetch(url + route, { method, headers: { ...auth, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  const upload = async (job, name, data, kind = 'image', withAuth = true) => {
    const r = await fetch(`${url}/v1/file?job=${encodeURIComponent(job)}&name=${encodeURIComponent(name)}&kind=${kind}`, { method: 'POST', headers: { ...(withAuth ? auth : {}), 'Content-Type': 'application/octet-stream' }, body: data });
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  return { bridge, call, upload };
}

test('normalizeTool accepts only known tools', () => {
  assert.equal(normalizeTool('image'), 'image');
  assert.equal(normalizeTool('IMAGE'), '');
  assert.equal(normalizeTool('rm -rf'), '');
  assert.equal(normalizeTool(undefined), '');
  assert.deepEqual([...TOOL_IDS].sort(), ['canvas', 'deep_research', 'guided', 'image', 'music', 'search', 'video']);
});

test('job carries tool (always, "" = clear) and personal only when boolean', async () => {
  const { bridge, call } = await harness();
  try {
    bridge.enqueue('vẽ mèo', 'vẽ mèo', [], { tool: 'image', personal: false });
    const a = await call('/v1/next');
    assert.equal(a.data.job.tool, 'image');
    assert.equal(a.data.job.personal, false);
    bridge.enqueue('hỏi', 'hỏi', [], { tool: 'evil', personal: 'yes' });
    const b = await call('/v1/next');
    assert.equal(b.data.job.tool, '');
    assert.equal('personal' in b.data.job, false);
  } finally { await bridge.stop(); }
});

test('/v1/file: needs token + live job, stores via handler, events carry metadata only', async () => {
  const saved = [];
  const { bridge, call, upload } = await harness();
  bridge.onReceiveFile = ({ name, data, jobId }) => { saved.push({ name, len: data.length, jobId }); return { id: '0123456789abcdef', name: 'gemini.png', mime: 'image/png', size: data.length, kind: 'image', path: 'C:/secret/path' }; };
  const events = [];
  bridge.on('job', j => events.push(j));
  try {
    const job = bridge.enqueue('vẽ', 'vẽ', [], { tool: 'image' });
    await call('/v1/next');
    assert.equal((await upload(job.id, 'gemini.png', PNG, 'image', false)).status, 401);
    assert.equal((await upload('nope', 'gemini.png', PNG)).status, 404);
    const ok = await upload(job.id, 'gemini.png', PNG);
    assert.equal(ok.status, 200);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].len, PNG.length);
    const files = bridge.getJob(job.id).files;
    assert.deepEqual(files, [{ id: '0123456789abcdef', name: 'gemini.png', mime: 'image/png', size: PNG.length, kind: 'image' }]);
    const last = events[events.length - 1];
    assert.ok(!JSON.stringify(events).includes('C:/secret/path'), 'không lộ đường dẫn');
    assert.ok(!('data' in (last.files[0] || {})), 'không phát byte');
    await call('/v1/result', 'POST', { id: job.id, status: 'final', text: '', fileErrors: 1 });
    assert.equal(bridge.getJob(job.id).fileErrors, 1);
  } finally { await bridge.stop(); }
});

test('/v1/file: handler errors map to status, too many / too big refused, cancelled job refused', async () => {
  const { bridge, call, upload } = await harness({ maxFileBytes: 64, maxFilesPerJob: 2 });
  let n = 0;
  bridge.onReceiveFile = () => { if (++n === 1) { const e = new Error('Loại tệp không được hỗ trợ.'); e.status = 415; throw e; } return { id: String(n).padStart(16, '0'), name: 'a.png', mime: 'image/png', size: 40, kind: 'image' }; };
  try {
    const job = bridge.enqueue('vẽ', 'vẽ', [], { tool: 'image' });
    await call('/v1/next');
    assert.equal((await upload(job.id, 'a.exe', PNG)).status, 415);
    assert.equal((await upload(job.id, 'big.png', Buffer.alloc(200))).status, 413);
    assert.equal((await upload(job.id, 'a.png', PNG)).status, 200);
    assert.equal((await upload(job.id, 'b.png', PNG)).status, 200);
    assert.equal((await upload(job.id, 'c.png', PNG)).status, 429);
    const job2 = bridge.enqueue('x', 'x', []);
    bridge.cancel(job2.id);
    assert.equal((await upload(job2.id, 'a.png', PNG)).status, 409);
  } finally { await bridge.stop(); }
});

test('/v1/file without a handler is 503', async () => {
  const { bridge, call, upload } = await harness();
  try {
    const job = bridge.enqueue('vẽ', 'vẽ', []);
    await call('/v1/next');
    assert.equal((await upload(job.id, 'a.png', PNG)).status, 503);
  } finally { await bridge.stop(); }
});

test('ui action (open Drive picker): needs a connection, delivered once via /v1/next, result emitted', async () => {
  const { bridge, call } = await harness();
  const ui = [];
  bridge.on('ui', ev => ui.push(ev));
  try {
    assert.equal(bridge.requestUiAction('upload', 'drive').ok, false, 'chưa kết nối ⇒ từ chối');
    await call('/v1/next');
    assert.equal(bridge.requestUiAction('upload', 'evil').ok, false);
    const req = bridge.requestUiAction('upload', 'drive');
    assert.equal(req.ok, true);
    const got = await call('/v1/next');
    assert.deepEqual(got.data.uiAction, { id: req.id, type: 'upload', target: 'drive' });
    const again = await call('/v1/next');
    assert.ok(!again.data.uiAction, 'chỉ giao một lần');
    assert.equal((await call('/v1/ui', 'POST', { actionId: req.id, ok: true })).status, 200);
    assert.deepEqual(ui.map(e => [e.id, e.ok]), [[req.id, true]]);
  } finally { await bridge.stop(); }
});

// ---------- main + preload + UI ----------
test('main/preload wire received:* and gemini:upload-source; media tools send only the description', () => {
  const main = read('desktop/main.cjs');
  for (const ch of ['received:read', 'received:info', 'received:open', 'received:reveal', 'received:save', 'gemini:upload-source']) {
    assert.ok(main.includes(`'${ch}'`), `main thiếu ${ch}`);
  }
  // Cả thư mục giữ lâu dài lẫn thư mục tạm đều nằm trong userData (ngoài dự án).
  assert.match(main, /new ReceivedStore\(path\.join\(userData,\s*'received'\),\s*\{\s*tempDir:\s*path\.join\(userData,\s*'media-temp'\)\s*\}\)/, 'tệp nhận về nằm trong userData');
  assert.match(main, /received\.purge\(\)[\s\S]{0,200}setInterval\(\(\) => \{ try \{ received\.purge\(\);/, 'dọn tệp tạm lúc mở app và định kỳ');
  const save = main.slice(main.indexOf("ipcMain.handle('received:save'"), main.indexOf("ipcMain.handle('gemini:upload-source'"));
  assert.ok(save.indexOf('copyFileSync') > 0 && save.indexOf('received.keep(meta.id)') > save.indexOf('copyFileSync'), 'chỉ giữ tệp khi người dùng đã Lưu xong');
  assert.ok(save.indexOf('if (res.canceled') < save.indexOf('received.keep'), 'huỷ hộp thoại Lưu thì không giữ');
  assert.match(main, /isMediaTool\(opts\)\s*\n?\s*\?\s*\{\s*prompt:\s*String\(question\)/);
  const preload = read('desktop/preload.cjs');
  for (const ch of ['received:read', 'received:info', 'received:open', 'received:reveal', 'received:save', 'gemini:upload-source', 'studio:ui']) assert.ok(preload.includes(`'${ch}'`), `preload thiếu ${ch}`);
  const app = read('src/App.tsx');
  assert.match(app, /<ReceivedFiles files=\{msg\.files\}/);
  assert.match(app, /<GeminiToolsMenu/);
  assert.match(app, /files: job\.files && job\.files\.length \? job\.files : m\.files/);
});

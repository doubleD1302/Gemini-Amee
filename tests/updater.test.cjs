'use strict';
// Tự cập nhật qua GitHub Releases: chỉ đúng repo, chỉ máy chủ tệp GitHub, xác minh SHA-256, chỉ cài khi người dùng bấm.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { UpdateManager, findInstallerAsset, safeAssetUrl, safeRedirect, clipNotes } = require('../desktop/updater.cjs');

const REPO = 'doubleD1302/Gemini-Amee';
const PAYLOAD = Buffer.from('MZ fake installer bytes '.repeat(500));
const SHA = crypto.createHash('sha256').update(PAYLOAD).digest('hex');
const DL = `https://github.com/${REPO}/releases/download/v0.6.0/Gemini.Project.Studio.Setup.0.6.0.exe`;

function release(over = {}) {
  return {
    tag_name: 'v0.6.0', html_url: `https://github.com/${REPO}/releases/tag/v0.6.0`, body: 'Ghi chú\r\n- menu mới', published_at: '2026-10-10T00:00:00Z', draft: false, prerelease: false,
    assets: [{ name: 'Gemini.Project.Studio.Setup.0.6.0.exe', size: PAYLOAD.length, digest: 'sha256:' + SHA, browser_download_url: DL }],
    ...over
  };
}

/** fetch giả: API trả release; link tải chuyển hướng 302 sang máy chủ tệp rồi trả các mảnh dữ liệu. */
function fakeFetch({ rel = release(), body = PAYLOAD, redirectTo = 'https://release-assets.githubusercontent.com/x/setup.exe?sig=1', apiStatus = 200 } = {}) {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push({ url, opts });
    if (url.startsWith('https://api.github.com/')) return { ok: apiStatus === 200, status: apiStatus, json: async () => rel };
    if (url === DL) return { ok: false, status: 302, headers: { get: k => (k === 'location' ? redirectTo : null) }, body: null };
    if (url === redirectTo) {
      const chunks = [body.subarray(0, 1000), body.subarray(1000)];
      return { ok: true, status: 200, headers: { get: () => null }, body: (async function* () { for (const c of chunks) yield new Uint8Array(c); })() };
    }
    throw new Error('unexpected url ' + url);
  };
  fn.calls = calls;
  return fn;
}

const tempDirs = [];
after(() => { for (const d of tempDirs) fs.rmSync(d, { recursive: true, force: true }); });

function manager(over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-upd-'));
  tempDirs.push(dir);
  const events = [];
  const states = [];
  const spawned = [];
  let quit = 0;
  const m = new UpdateManager({
    current: '0.5.0', dir, fetchFn: fakeFetch(), canInstall: () => true,
    spawn: (file, args, opts) => { spawned.push({ file, args, opts }); return { unref() {} }; },
    quit: () => { quit++; }, onEvent: e => events.push(e), onChange: s => states.push(s.status), ...over
  });
  return { m, dir, events, states, spawned, quits: () => quit };
}

test('findInstallerAsset: matches the Setup exe of that version from this repo only, with a GitHub sha256 digest', () => {
  assert.deepEqual(findInstallerAsset(release(), '0.6.0'), { name: 'Gemini.Project.Studio.Setup.0.6.0.exe', url: DL, size: PAYLOAD.length, sha256: SHA });
  const asset = release().assets[0];
  const variant = (patch) => findInstallerAsset(release({ assets: [{ ...asset, ...patch }] }), '0.6.0');
  assert.ok(variant({ name: 'Gemini Project Studio Setup 0.6.0.exe' }), 'spaces kept');
  assert.equal(variant({ name: 'Gemini.Project.Studio.0.6.0.Portable.exe' }), null, 'portable build is not the installer');
  assert.equal(variant({ name: 'Gemini.Project.Studio.Setup.0.5.9.exe' }), null, 'other version');
  assert.equal(variant({ digest: undefined }), null, 'no digest ⇒ never auto-installed');
  assert.equal(variant({ digest: 'sha1:abc' }), null);
  assert.equal(variant({ browser_download_url: 'https://evil.example/Setup.exe' }), null);
  assert.equal(variant({ browser_download_url: `https://github.com/someone/else/releases/download/v0.6.0/x.exe` }), null, 'another repo');
  assert.equal(variant({ size: 900 * 1024 * 1024 }), null, 'too large');
  assert.equal(findInstallerAsset({ assets: 'nope' }, '0.6.0'), null);
});

test('URL guards: asset links stay in the repo; redirects only to GitHub file hosts over https', () => {
  assert.equal(safeAssetUrl(DL), DL);
  assert.equal(safeAssetUrl(`http://github.com/${REPO}/releases/download/v1/x.exe`), '');
  assert.equal(safeAssetUrl(`https://user:pw@github.com/${REPO}/releases/download/v1/x.exe`), '');
  assert.ok(safeRedirect('https://objects.githubusercontent.com/a', DL));
  assert.ok(safeRedirect('https://release-assets.githubusercontent.com/a', DL));
  assert.equal(safeRedirect('https://evil.example/a', DL), '');
  assert.equal(safeRedirect('http://objects.githubusercontent.com/a', DL), '');
  assert.equal(clipNotes('a\u0000b\r\nc'), 'ab\nc');
});

test('check → downloads in the background, verifies SHA-256, becomes ready; installs only when asked', async () => {
  const { m, dir, events, states, spawned, quits } = manager();
  const snap = await m.check({ manual: false });
  assert.equal(snap.status, 'ready');
  assert.equal(snap.canInstall, true);
  assert.equal(snap.latest, '0.6.0');
  assert.match(snap.notes, /menu mới/);
  assert.deepEqual(events.map(e => e.type), ['available', 'ready']);
  for (const event of events) {
    assert.deepEqual(event.release, { notes: snap.notes, publishedAt: '2026-10-10T00:00:00Z', url: snap.url });
  }
  assert.ok(states.includes('checking') && states.includes('downloading'));
  const file = path.join(dir, 'Amee-Setup-0.6.0.exe');
  assert.deepEqual(fs.readFileSync(file), PAYLOAD);
  assert.equal(fs.existsSync(file + '.part'), false);
  assert.equal(spawned.length, 0, 'nothing runs until the user clicks restart');
  const api = m.fetchFn.calls[0];
  assert.equal(api.url, `https://api.github.com/repos/${REPO}/releases/latest`);
  assert.equal(api.opts.redirect, 'error');
  assert.equal(m.fetchFn.calls[1].opts.redirect, 'manual', 'redirects are followed by hand and checked');

  const r = await m.installAndRestart();
  assert.deepEqual(r, { ok: true });
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].file, file);
  assert.deepEqual(spawned[0].args, ['--updated', '/S', '--force-run']);
  assert.equal(spawned[0].opts.detached, true);
  assert.equal(quits(), 1);
  assert.equal((await m.installAndRestart()).ok, false, 'a second click does not spawn twice');
});

test('a hash mismatch, a foreign redirect or a short file is never kept or run', async () => {
  for (const fetchFn of [
    fakeFetch({ body: Buffer.concat([PAYLOAD.subarray(0, PAYLOAD.length - 1), Buffer.from('X')]) }),
    fakeFetch({ redirectTo: 'https://evil.example/setup.exe' }),
    fakeFetch({ body: PAYLOAD.subarray(0, 100) })
  ]) {
    const { m, dir, events, spawned } = manager({ fetchFn });
    const snap = await m.check();
    assert.equal(snap.status, 'error');
    assert.deepEqual(fs.readdirSync(dir), [], 'no partial or bad file left behind');
    assert.equal(events.at(-1).type, 'error');
    assert.equal((await m.installAndRestart()).ok, false);
    assert.equal(spawned.length, 0);
  }
});

test('a tampered file on disk is caught again right before installing', async () => {
  const { m, dir, spawned } = manager();
  await m.check();
  fs.writeFileSync(path.join(dir, 'Amee-Setup-0.6.0.exe'), 'tampered');
  const r = await m.installAndRestart();
  assert.equal(r.ok, false);
  assert.equal(spawned.length, 0);
  assert.equal(m.snapshot().status, 'error');
});

test('copies that cannot self-install (portable, unpacked, dev) only announce the release page', async () => {
  const { m, events, spawned } = manager({ canInstall: () => false });
  const snap = await m.check();
  assert.equal(snap.status, 'available');
  assert.equal(snap.canInstall, false);
  assert.equal(snap.url, `https://github.com/${REPO}/releases/tag/v0.6.0`);
  assert.deepEqual(events, [{
    type: 'available', version: '0.6.0', url: snap.url, installable: false,
    release: { notes: snap.notes, publishedAt: '2026-10-10T00:00:00Z', url: snap.url }
  }]);
  assert.equal(m.fetchFn.calls.length, 1, 'no download');
  assert.equal((await m.installAndRestart()).ok, false);
  assert.equal(spawned.length, 0);
});

test('latest / no releases / drafts / bad tags / network errors never throw; background errors stay quiet', async () => {
  let { m } = manager({ fetchFn: fakeFetch({ rel: release({ tag_name: 'v0.5.0' }) }) });
  assert.equal((await m.check()).status, 'latest');
  ({ m } = manager({ fetchFn: fakeFetch({ apiStatus: 404 }) }));
  assert.equal((await m.check()).status, 'latest');
  ({ m } = manager({ fetchFn: fakeFetch({ rel: release({ prerelease: true }) }) }));
  assert.equal((await m.check()).status, 'error');
  ({ m } = manager({ fetchFn: fakeFetch({ rel: release({ tag_name: 'nightly' }) }) }));
  assert.equal((await m.check({ manual: false })).status, 'idle');
  ({ m } = manager({ fetchFn: async () => { throw new Error('ENOTFOUND'); } }));
  assert.match((await m.check()).message, /ENOTFOUND/);
  ({ m } = manager({ fetchFn: async () => { throw new Error('offline'); } }));
  assert.equal((await m.check({ manual: false })).status, 'idle', 'a failed background check does not show an error');
});

test('a verified download is reused; old and partial installers are cleaned at start', async () => {
  const { m, dir } = manager();
  fs.writeFileSync(path.join(dir, 'Amee-Setup-0.6.0.exe'), PAYLOAD);
  fs.writeFileSync(path.join(dir, 'Amee-Setup-0.4.0.exe'), 'old');
  fs.writeFileSync(path.join(dir, 'Amee-Setup-0.6.0.exe.part'), 'half');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'not ours');
  m.timers = { set: () => null, every: () => null, clear() {}, clearEvery() {} };
  m.start();
  assert.deepEqual(fs.readdirSync(dir).sort(), ['Amee-Setup-0.6.0.exe', 'notes.txt']);
  const snap = await m.check();
  assert.equal(snap.status, 'ready');
  assert.equal(m.fetchFn.calls.length, 1, 'only the API call: the cached file matched the digest');
});

test('scheduling: first check after ~15s then every 6 hours, skipped while auto-update is off', async () => {
  const scheduled = [];
  let enabled = false;
  const { m } = manager({
    enabled: () => enabled,
    setTimeout: (fn, ms) => { scheduled.push({ fn, ms, kind: 'once' }); return { unref() {} }; },
    setInterval: (fn, ms) => { scheduled.push({ fn, ms, kind: 'every' }); return { unref() {} }; },
    clearTimeout() {}, clearInterval() {}
  });
  m.start();
  assert.deepEqual(scheduled.map(s => [s.kind, s.ms]), [['once', 15000], ['every', 6 * 60 * 60 * 1000]]);
  scheduled[0].fn();
  assert.equal(m.fetchFn.calls.length, 0, 'auto-update off ⇒ no request');
  enabled = true;
  scheduled[1].fn();
  await m._checking;
  assert.equal(m.fetchFn.calls[0].url, `https://api.github.com/repos/${REPO}/releases/latest`);
});

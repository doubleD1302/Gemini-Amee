'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const workspace = require('../desktop/workspace.cjs');
const { webUrl, openReplyPath } = require('../desktop/reply-links.cjs');

function fixture(t) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'amee-links-')));
  const root = path.join(tmp, 'Amee');
  const folder = path.join(root, 'Đồ họa (2)');
  const other = path.join(tmp, 'Second');
  fs.mkdirSync(folder, { recursive: true });
  fs.mkdirSync(other);
  const file = path.join(folder, 'ảnh mẫu.ts');
  fs.writeFileSync(file, 'hello\n');
  fs.writeFileSync(path.join(other, 'app.ts'), 'mounted');
  const [mount] = workspace.setExtraFolders(root, [other]);
  t.after(() => {
    workspace.setExtraFolders(root, []);
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  const calls = [];
  const shell = {
    openPath: async p => { calls.push(['folder', p]); return ''; },
    showItemInFolder: p => calls.push(['reveal', p])
  };
  const open = (p, preview = true) => openReplyPath(shell, root, p, preview);
  return { root, other, mount, folder, file, calls, shell, open };
}

test('only HTTP(S) destinations are passed to the default browser with their original query and fragment', () => {
  const url = 'https://example.org/docs_(new)?a=x%2Fy&b=2#section-1';
  assert.equal(webUrl(url), url);
  assert.equal(webUrl('http://localhost:5173/'), 'http://localhost:5173/');
  for (const unsafe of ['file:///tmp/a', 'javascript:alert(1)', 'data:text/plain,hi', 'https://', 'http://x@y.test', 'https://example.org\nabc', '//example.org', null]) {
    assert.equal(webUrl(unsafe), null);
  }
});

test('open the exact folder and preview the right project file and line, including mounts', async t => {
  const { open, folder, file, other, mount, calls } = fixture(t);
  assert.deepEqual(await open('.\\Đồ họa (2)\\'), { kind: 'folder' });
  await open(folder);
  await open(mount.alias + ':/');
  assert.deepEqual(calls, [['folder', folder], ['folder', folder], ['folder', other]]);
  for (const value of [file + ':18:7', './Đồ họa (2)/ảnh mẫu.ts#L18-L23', 'Đồ họa (2)\\ảnh mẫu.ts#L18C3']) {
    assert.deepEqual(await open(value), { kind: 'preview', path: 'Đồ họa (2)/ảnh mẫu.ts', line: 18 });
  }
  assert.deepEqual(await open(path.join(other, 'app.ts') + ':7'), { kind: 'preview', path: mount.alias + ':/app.ts', line: 7 });
  assert.equal(calls.length, 3);
});

test('never execute files from a response, even with absolute paths or no active project', async t => {
  const { root, file, calls, shell, open } = fixture(t);
  for (const filename of ['setup.exe', 'open.cmd', 'page.url', '.env', 'binary.bin']) {
    fs.writeFileSync(path.join(root, filename), Buffer.from([0, 1]));
    assert.deepEqual(await open(filename), { kind: 'reveal' });
    assert.deepEqual(calls.at(-1), ['reveal', path.join(root, filename)]);
  }
  assert.deepEqual(await open(file, false), { kind: 'reveal' });
  assert.deepEqual(await openReplyPath(shell, null, file, true), { kind: 'reveal' });
  assert.deepEqual(await openReplyPath(shell, null, root, true), { kind: 'folder' });
  await assert.rejects(openReplyPath(shell, null, 'src', true));
  shell.openPath = async () => 'OS could not open folder';
  await assert.rejects(open(root), /could not open/);
});

test('missing, network, scheme, traversal and escaping junction targets never reach the shell', async t => {
  const { root, other, calls, open } = fixture(t);
  fs.symlinkSync(other, path.join(root, 'escape'), 'junction');
  for (const value of [null, '', 'missing', 'https://example.org', 'file:///tmp/a', 'javascript:alert(1)', 'C:relative',
    '../Second', 'x\0y', '\\\\server\\share', '//?/C:/', 'unmounted:/', 'escape', 'escape/app.ts']) {
    await assert.rejects(open(value), undefined, String(value));
  }
  assert.deepEqual(calls, []);
});

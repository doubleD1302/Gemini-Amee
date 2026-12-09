'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { ProjectStore, sameFolder } = require('../desktop/projects.cjs');

function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-project-library-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const file = path.join(base, 'user-data', 'projects.json');
  function make(name) {
    const folder = path.join(base, name);
    fs.mkdirSync(folder);
    return fs.realpathSync(folder);
  }
  return { file, make, store: new ProjectStore(file) };
}

test('reopens the last selected folder after loading a new store, independently of the primary folder', t => {
  const { store, file, make } = fixture(t);
  const app = make('app');
  const docs = make('docs');
  const { active } = store.openFolder(app);
  store.addFolders(active.projectId, [docs, docs]);
  store.update(active.projectId, { name: 'Amee', pinned: true, primary: docs, actions: [{ name: 'Test', command: 'npm test' }] });
  assert.equal(new ProjectStore(file).restore(), app);
  store.activate(active.projectId);
  const restored = new ProjectStore(file);
  assert.equal(restored.restore(), docs);
  assert.deepEqual(restored.get(active.projectId).folders, [docs, app]);
  assert.equal(restored.get(active.projectId).pinned, true);
  assert.deepEqual(restored.get(active.projectId).actions, [{ name: 'Test', command: 'npm test' }]);
  const copy = restored.snapshot();
  copy.projects[0].folders.length = 0;
  assert.equal(restored.restore(), docs);
});

test('unavailable paths and an absent registry do not open a different folder on restart', t => {
  const { store, file, make } = fixture(t);
  assert.equal(store.restore(), null);
  const other = make('other');
  const last = make('last');
  store.openFolder(other);
  const { active } = store.openFolder(last);
  fs.rmdirSync(last);
  const restored = new ProjectStore(file);
  assert.throws(() => restored.restore(), /Không mở được thư mục/);
  assert.equal(restored.snapshot().active.root, last);
  assert.equal(restored.snapshot().projects.length, 2);
  fs.mkdirSync(last);
  assert.equal(restored.restore(), last);
  restored.remove(active.projectId);
  assert.equal(new ProjectStore(file).restore(), null);
  assert.equal(fs.statSync(last).isDirectory(), true);
});

test('requires registered roots, rejects shared folders, and keeps configuration atomic', t => {
  const { store, file, make } = fixture(t);
  const folderA = make('a');
  const folderB = make('b');
  const orphan = make('unregistered');
  const { active: first } = store.openFolder(folderA);
  const { active: second } = store.openFolder(folderB);
  assert.throws(() => store.activate(first.projectId, orphan), /chưa được thêm/);
  assert.throws(() => store.addFolders(first.projectId, [orphan, folderB]), /dự án khác/);
  assert.throws(() => store.update(first.projectId, { name: 'changed', primary: folderB }), /chưa được thêm/);
  assert.throws(() => store.update(first.projectId, { actions: [{ name: 'Test', command: '' }] }), /câu lệnh/);
  assert.deepEqual(store.get(first.projectId).folders, [folderA]);
  assert.equal(store.get(first.projectId).name, 'a');
  assert.deepEqual(new ProjectStore(file).snapshot().active, second);
  assert.throws(() => store.removeFolder(second.projectId, folderB), /thư mục cuối cùng/);
  store.addFolders(second.projectId, [orphan]);
  assert.throws(() => store.removeFolder(second.projectId, folderB), /đang mở/);
  store.activate(second.projectId, orphan);
  store.removeFolder(second.projectId, folderB);
  assert.equal(sameFolder(new ProjectStore(file).restore(), orphan), true);
  assert.equal(fs.statSync(folderB).isDirectory(), true);
});

test('a previously authorized directory replaced by a symlink is not automatically opened', t => {
  const { store, file, make } = fixture(t);
  const folder = make('project');
  const elsewhere = make('elsewhere');
  store.openFolder(folder);
  fs.rmdirSync(folder);
  fs.symlinkSync(elsewhere, folder, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => new ProjectStore(file).restore(), /Không mở được thư mục/);
});

test('named groups and manual ordering persist without changing the active folder', t => {
  const { store, file, make } = fixture(t);
  const { active: first } = store.openFolder(make('a'));
  const { active: second } = store.openFolder(make('b'));
  const { active: other } = store.openFolder(make('c'));
  store.update(first.projectId, { section: ' Work ' });
  store.update(second.projectId, { section: 'Work' });
  const [top, bottom] = [store.get(first.projectId), store.get(second.projectId)]
    .sort((a, b) => b.lastOpened - a.lastOpened || a.name.localeCompare(b.name));
  store.reorder(bottom.id, -1);
  const reopened = new ProjectStore(file);
  assert.equal(reopened.get(bottom.id).section, 'Work');
  assert.equal(reopened.get(bottom.id).order, 0);
  assert.equal(reopened.get(top.id).order, 1);
  assert.equal(reopened.get(other.projectId).order, null);
  assert.equal(reopened.restore(), other.root);
  reopened.update(bottom.id, { pinned: true });
  assert.equal(reopened.get(bottom.id).order, null);
  assert.equal(reopened.get(bottom.id).section, 'Work');
});

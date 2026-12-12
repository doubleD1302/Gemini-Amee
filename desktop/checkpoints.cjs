'use strict';
/**
 * Checkpoint lưu NGOÀI project (thư mục userData của app) để có thể hoàn tác mọi
 * thay đổi do agent/nút Vibe tạo ra, không làm bẩn thư mục dự án.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { locate } = require('./workspace.cjs');

const MAX_PER_WORKSPACE = 300;
const sha = s => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

class CheckpointStore {
  constructor(dir) {
    this.dir = dir;
  }
  wsDir(root) {
    const key = crypto.createHash('sha1').update(String(root)).digest('hex').slice(0, 16);
    const d = path.join(this.dir, key);
    fs.mkdirSync(d, { recursive: true });
    return d;
  }
  readIndex(root) {
    try { return JSON.parse(fs.readFileSync(path.join(this.wsDir(root), 'index.json'), 'utf8')); } catch { return []; }
  }
  writeIndex(root, items) {
    const file = path.join(this.wsDir(root), 'index.json');
    const tmp = file + '.' + crypto.randomUUID() + '.tmp';
    try {
      fs.writeFileSync(tmp, JSON.stringify(items), 'utf8');
      fs.renameSync(tmp, file);
    } finally { fs.rmSync(tmp, { force: true }); }
  }
  /**
   * @param previous nội dung trước khi ghi (null nếu file mới)
   * @param next     nội dung sau khi ghi ('' nếu xoá file với meta.deleted=true)
   */
  record(root, relPath, previous, next, meta = {}) {
    const d = this.wsDir(root);
    const id = `cp_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const deleted = meta.deleted === true;
    const nextStr = String(next == null ? '' : next);
    if (previous !== null) fs.writeFileSync(path.join(d, `${id}.prev`), previous, 'utf8');
    if (!deleted) fs.writeFileSync(path.join(d, `${id}.next`), nextStr, 'utf8');
    const folder = locate(root, relPath).mount?.root;   // file thuộc thư mục mở kèm: nhớ đúng thư mục thật
    const entry = {
      id, path: relPath, ...(folder ? { folder } : {}), created: previous === null, deleted, hasNext: !deleted, at: Date.now(),
      prevHash: previous !== null ? sha(previous) : null,
      nextHash: deleted ? null : sha(nextStr),
      source: meta.source || 'agent', note: meta.note || '',
      milestoneId: typeof meta.milestoneId === 'string' ? meta.milestoneId.slice(0, 60) : '',
      milestoneLabel: typeof meta.milestoneLabel === 'string' ? meta.milestoneLabel.slice(0, 140) : '',
      undone: false
    };
    const items = this.readIndex(root);
    items.push(entry);
    while (items.length > MAX_PER_WORKSPACE) {
      const old = items.shift();
      try { fs.rmSync(path.join(d, `${old.id}.prev`), { force: true }); } catch { /* ignore */ }
      try { fs.rmSync(path.join(d, `${old.id}.next`), { force: true }); } catch { /* ignore */ }
    }
    this.writeIndex(root, items);
    return entry;
  }
  list(root) {
    return this.readIndex(root).slice().reverse();
  }
  _apply(root, items, targets, io, redo, force) {
    const selected = new Set(targets.map(e => e.id));
    const paths = new Set();
    const lastTarget = new Map();
    const keyOf = rel => {
      const normalized = path.normalize(rel);
      return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
    };
    for (const [i, entry] of items.entries()) {
      if (selected.has(entry.id)) lastTarget.set(keyOf(entry.path), i);
    }
    for (const [i, entry] of items.entries()) {
      const key = keyOf(entry.path);
      if (selected.has(entry.id)) paths.add(key);
      else if (paths.has(key) && (!entry.undone || (redo && i < lastTarget.get(key)))) {
        const err = new Error(`${entry.path} có checkpoint của mốc "${entry.milestoneLabel || entry.milestoneId || entry.id}" xen kẽ hoặc mới hơn. Hãy hoàn tác từng checkpoint từ mới đến cũ, hoặc làm lại từ cũ đến mới.`);
        err.code = 'CONFLICT';
        throw err;
      }
    }

    // Tên thư mục mở kèm có thể đã trỏ sang thư mục khác kể từ lúc ghi checkpoint.
    for (const e of targets) {
      if (e.folder && locate(root, e.path).mount?.root !== e.folder) throw new Error(`${e.path} thuộc thư mục ${e.folder}, hiện không còn mở cùng dự án. Hãy bật lại thư mục đó.`);
    }
    const changes = new Map();
    const dir = this.wsDir(root);
    const conflicts = [];
    for (const e of redo ? targets : targets.slice().reverse()) {
      const key = keyOf(e.path);
      if (!changes.has(key)) {
        const initial = io.read(e.path);
        changes.set(key, { path: e.path, initial, result: initial });
      }
      const change = changes.get(key);
      const expected = redo ? e.prevHash : e.nextHash;
      const expectedAbsent = redo ? e.created : e.deleted;
      const current = change.result;
      if (!force && (expectedAbsent ? current !== null : current === null || (expected && sha(current) !== expected))) {
        conflicts.push(`${e.path} ${current === null ? 'đã bị xoá' : 'đã thay đổi'} sau checkpoint.`);
      }
      const remove = redo ? e.deleted : e.created;
      if (remove) change.result = null;
      else {
        const file = path.join(dir, e.id + (redo ? '.next' : '.prev'));
        if (!fs.existsSync(file)) throw new Error(`Thiếu bản lưu của checkpoint ${e.id} cho ${e.path}.`);
        change.result = fs.readFileSync(file, 'utf8');
        const storedHash = redo ? e.nextHash : e.prevHash;
        if (storedHash && sha(change.result) !== storedHash) throw new Error(`Bản lưu của checkpoint ${e.id} cho ${e.path} đã hỏng.`);
      }
    }
    if (conflicts.length) {
      const err = new Error('Xung đột file: ' + [...new Set(conflicts)].join(' '));
      err.code = 'CONFLICT';
      throw err;
    }

    const applied = [];
    const write = (rel, content) => content === null ? io.remove(rel) : io.write(rel, content);
    try {
      for (const change of changes.values()) {
        if (change.initial === change.result) continue;
        write(change.path, change.result);
        applied.push(change);
      }
      for (const e of targets) e.undone = !redo;
      this.writeIndex(root, items);
    } catch (error) {
      for (const change of applied.reverse()) write(change.path, change.initial);
      throw error;
    }
    return [...changes.values()].map(c => c.path);
  }
  undo(root, id, io, { force = false } = {}) {
    const items = this.readIndex(root);
    const entry = items.find(e => e.id === id);
    if (!entry) throw new Error('Checkpoint not found');
    if (entry.undone) throw new Error('Checkpoint already undone');
    this._apply(root, items, [entry], io, false, force);
    return entry;
  }
  redo(root, id, io, { force = false } = {}) {
    const items = this.readIndex(root);
    const entry = items.find(e => e.id === id);
    if (!entry) throw new Error('Checkpoint not found');
    if (!entry.undone) throw new Error('Checkpoint chưa được hoàn tác.');
    this._apply(root, items, [entry], io, true, force);
    return entry;
  }
  _milestone(root, milestoneId, io, redo, force) {
    const mid = String(milestoneId || '').trim();
    if (!mid) throw new Error('Thiếu mã mốc yêu cầu.');
    const items = this.readIndex(root);
    const targets = items.filter(e => e.milestoneId === mid && !!e.undone === redo);
    if (!targets.length) throw new Error(redo ? 'Không có thay đổi đã hoàn tác nào ở mốc này để làm lại.' : 'Không có thay đổi nào chưa hoàn tác ở mốc này.');
    const paths = this._apply(root, items, targets, io, redo, force);
    return { milestoneId: mid, label: targets[0].milestoneLabel || '', count: targets.length, paths };
  }
  undoMilestone(root, milestoneId, io, { force = false } = {}) {
    return this._milestone(root, milestoneId, io, false, force);
  }
  redoMilestone(root, milestoneId, io, { force = false } = {}) {
    return this._milestone(root, milestoneId, io, true, force);
  }
}

module.exports = { CheckpointStore, sha };

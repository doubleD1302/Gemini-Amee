'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const key = value => createHash('sha256').update(value).digest('hex');
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + randomUUID() + '.tmp';
  try { fs.writeFileSync(tmp, JSON.stringify(value)); fs.renameSync(tmp, file); }
  finally { fs.rmSync(tmp, { force: true }); }
}

class WorkHistory {
  constructor(dir, changed) { this.dir = dir; this.changed = changed; this.roots = new Map(); }
  folder(root) { return path.join(this.dir, key(root)); }
  summaries(root) {
    if (this.roots.has(root)) return this.roots.get(root);
    const rows = new Map();
    const dir = this.folder(root);
    if (fs.existsSync(dir)) for (const name of fs.readdirSync(dir)) {
      if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
      try {
        const { row } = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
        if (row.root === root && name === row.id + '.json') rows.set(row.id, row);
      } catch { /* An unreadable entry must not hide the other sessions. */ }
    }
    this.roots.set(root, rows);
    return rows;
  }
  save(root, kind, slot, sourceRoot, data) {
    const nativeId = kind === 'agent' ? data.run?.id : data.historyId;
    const title = kind === 'agent' ? data.run?.goal : data.title || data.goal;
    if (!root || !nativeId || !title) return;
    const id = key(JSON.stringify([sourceRoot, kind, nativeId]));
    const row = { id, nativeId, kind, slot, root, sourceRoot, title: title.slice(0, 160), updatedAt: data.savedAt || Date.now() };
    const rows = this.summaries(root);
    writeJson(path.join(this.folder(root), id + '.json'), { row, data });
    rows.set(id, row);
    this.changed?.(row);
  }
  read(root, id) {
    if (!this.summaries(root).has(id)) throw new Error('Không tìm thấy phiên trong dự án này.');
    return JSON.parse(fs.readFileSync(path.join(this.folder(root), id + '.json'), 'utf8'));
  }
}
// Commit the list only after every changed chat has a complete payload on disk.
class ChatHistory {
  constructor(dir) {
    this.file = path.join(dir, 'chat-history.json');
    this.dir = path.join(dir, 'chats');
    this.index = null;
  }
  load() {
    if (!fs.existsSync(this.file)) { this.index = new Map(); return null; }
    const index = new Map(JSON.parse(fs.readFileSync(this.file, 'utf8')));
    const chats = [...index].map(([id, name]) => {
      if (!/^[a-f0-9-]{36}\.json$/.test(name)) throw new Error('Lịch sử chat không hợp lệ.');
      const chat = JSON.parse(fs.readFileSync(path.join(this.dir, name), 'utf8'));
      if (chat.id !== id) throw new Error('Mã phiên chat không khớp.');
      return chat;
    });
    this.index = index;
    return chats;
  }
  save(ids, changed) {
    if (!this.index) this.load();
    const next = new Map(ids.map(id => [id, this.index.get(id)]));
    for (const chat of changed) {
      if (!next.has(chat.id)) throw new Error('Mã phiên chat không hợp lệ.');
      const name = randomUUID() + '.json';
      writeJson(path.join(this.dir, name), chat);
      next.set(chat.id, name);
    }
    if ([...next.values()].some(v => !v)) throw new Error('Thiếu dữ liệu phiên chat.');
    writeJson(this.file, [...next]);
    const previous = this.index;
    this.index = next;
    for (const [id, name] of previous) if (name !== next.get(id)) {
      try { fs.rmSync(path.join(this.dir, name), { force: true }); } catch { /* a scanner may temporarily lock the old payload */ }
    }
  }
}
module.exports = { WorkHistory, ChatHistory };

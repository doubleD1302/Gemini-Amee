'use strict';
/**
 * Hộp thông báo trong app (chuông trên thanh trên cùng): bản mới, Agent/CLI xong hoặc cần bạn, lỗi Gemini.
 * Lưu bền ở userData/notifications.json (NGOÀI project, ghi nguyên tử), tối đa MAX_ITEMS mục mới nhất.
 * Nội dung chỉ là tiêu đề/mô tả ngắn đã rút gọn (không bao giờ chứa nội dung file hay prompt đầy đủ);
 * dữ liệu đọc từ đĩa được kiểm tra kiểu/độ dài trước khi dùng.
 */
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { clip } = require('./notify.cjs');

const MAX_ITEMS = 100;
const MAX_FILE_BYTES = 256 * 1024;
const KINDS = new Set(['update', 'agent', 'cli', 'chat', 'info']);
const ACTIONS = new Set(['', 'install', 'release']);
const DEDUPE_MS = 10 * 60 * 1000;

function cleanItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw.id) ? raw.id : null;
  const at = Number(raw.at);
  const title = clip(raw.title, 80);
  if (!id || !Number.isFinite(at) || at <= 0 || !title) return null;
  return {
    id, at, title,
    body: clip(raw.body, 240),
    kind: KINDS.has(raw.kind) ? raw.kind : 'info',
    key: typeof raw.key === 'string' ? raw.key.slice(0, 120) : '',
    action: ACTIONS.has(raw.action) ? raw.action : '',
    version: typeof raw.version === 'string' && /^\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[0-9A-Za-z.-]{1,30})?$/.test(raw.version) ? raw.version : '',
    read: raw.read === true
  };
}

class Inbox {
  constructor(file, { onChange, now = Date.now } = {}) {
    this.file = file;
    this.onChange = onChange || (() => {});
    this.now = now;
    this.items = this._read();
  }

  _read() {
    try {
      if (fs.statSync(this.file).size > MAX_FILE_BYTES) return [];
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return (Array.isArray(data) ? data : []).map(cleanItem).filter(Boolean).sort((a, b) => b.at - a.at).slice(0, MAX_ITEMS);
    } catch { return []; }
  }

  _save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${randomUUID()}.tmp`;
      try { fs.writeFileSync(tmp, JSON.stringify(this.items)); fs.renameSync(tmp, this.file); }
      finally { fs.rmSync(tmp, { force: true }); }
    } catch { /* không lưu được thì vẫn giữ trong bộ nhớ */ }
    try { this.onChange(this.snapshot()); } catch { /* bỏ qua */ }
  }

  snapshot() { return { items: this.items.map(item => ({ ...item })), unread: this.items.filter(item => !item.read).length }; }

  /** Thêm thông báo; cùng `key` trong 10 phút ⇒ bỏ qua (chống trùng). @returns mục đã thêm hoặc null */
  add({ title, body = '', kind = 'info', key = '', action = '', version = '' }) {
    const at = this.now();
    if (key && this.items.some(item => item.key === key && at - item.at < DEDUPE_MS)) return null;
    const item = cleanItem({ id: randomUUID().replace(/-/g, '').slice(0, 20), at, title, body, kind, key, action, version, read: false });
    if (!item) return null;
    this.items = [item, ...this.items].slice(0, MAX_ITEMS);
    this._save();
    return item;
  }

  /** Đánh dấu đã đọc một mục (id) hoặc tất cả (không có id). */
  markRead(id) {
    let changed = false;
    this.items = this.items.map(item => {
      if ((id && item.id !== id) || item.read) return item;
      changed = true;
      return { ...item, read: true };
    });
    if (changed) this._save();
    return this.snapshot();
  }

  remove(id) {
    const before = this.items.length;
    this.items = this.items.filter(item => item.id !== id);
    if (this.items.length !== before) this._save();
    return this.snapshot();
  }

  clear() {
    this.items = [];
    this._save();
    return this.snapshot();
  }

  /** Thông báo cập nhật cũ không còn bấm cài được (đã cài xong / bản khác): bỏ nút hành động. */
  retireUpdateActions(keepVersion = '') {
    let changed = false;
    this.items = this.items.map(item => {
      if (item.kind !== 'update' || !item.action || item.version === keepVersion) return item;
      changed = true;
      return { ...item, action: '' };
    });
    if (changed) this._save();
  }
}

module.exports = { Inbox, cleanItem, MAX_ITEMS };

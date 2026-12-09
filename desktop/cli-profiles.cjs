'use strict';
/**
 * Hồ sơ (profile) cho Codex CLI và Antigravity CLI (agy). Mỗi profile = MỘT thư mục riêng trong thư mục người dùng,
 * đăng nhập một tài khoản riêng:
 *   - codex: CODEX_HOME=~/.codex-<tên>   (auth.json, config.toml, models_cache.json, sessions/…)
 *   - agy:   USERPROFILE/HOME/APPDATA/LOCALAPPDATA trỏ vào ~/.agy-<tên>   (agy lưu đăng nhập dưới AppData của "người dùng" đó)
 * Danh sách profile lưu ở userData (NGOÀI project). Ứng dụng KHÔNG BAO GIỜ đọc nội dung file đăng nhập
 * (auth.json, credential…): chỉ kiểm tra file có tồn tại hay không.
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const KINDS = Object.freeze(['codex', 'agy']);
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const DEFAULT_CODEX = Object.freeze(['default']);
const DEFAULT_AGY_COUNT = 3;
const MAX_PROFILES = 40;
const LABEL = { codex: 'Codex CLI', agy: 'Antigravity CLI' };

function dirFor(kind, name, home) {
  return path.join(home, kind === 'codex' ? `.codex-${name}` : `.agy-${name}`);
}
function safeName(raw) {
  const name = String(raw == null ? '' : raw).trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (!NAME_RE.test(name)) throw new Error('Tên profile chỉ gồm chữ thường không dấu, số và dấu gạch ngang (tối đa 32 ký tự).');
  return name;
}
function exists(p) { try { fs.accessSync(p); return true; } catch { return false; } }
function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }

/** Biến môi trường để chạy CLI dưới profile này. Không đụng tới biến khác. */
function envFor(profile, baseEnv = process.env) {
  const env = { ...baseEnv };
  if (profile.kind === 'codex') {
    env.CODEX_HOME = profile.home;
  } else {
    env.USERPROFILE = profile.home;
    env.HOME = profile.home;
    env.APPDATA = path.join(profile.home, 'AppData', 'Roaming');
    env.LOCALAPPDATA = path.join(profile.home, 'AppData', 'Local');
  }
  return env;
}

/** Khung thư mục tối thiểu cho một profile agy (giống cấu trúc ~/.agy-accountN có sẵn). */
function scaffoldAgy(home) {
  for (const sub of ['.gemini', path.join('AppData', 'Local'), path.join('AppData', 'Roaming')]) {
    fs.mkdirSync(path.join(home, sub), { recursive: true });
  }
}

/** Đọc vài khoá cấp cao nhất của config.toml (không phải file bí mật) để hiển thị mặc định của profile. */
function readCodexConfig(home) {
  const out = {};
  let text = '';
  try { text = fs.readFileSync(path.join(home, 'config.toml'), 'utf8').slice(0, 64 * 1024); } catch { return out; }
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) break;               // chỉ các khoá trước bảng đầu tiên
    const m = line.match(/^\s*(model|model_reasoning_effort|service_tier)\s*=\s*"([^"\n]{0,80})"/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

class CliProfileStore {
  /**
   * @param {string} file  đường dẫn JSON trong userData
   * @param {{home?: string}} [opts] thư mục người dùng (test ghi đè)
   */
  constructor(file, opts = {}) {
    this.file = file;
    this.home = opts.home || os.homedir();
    this.profiles = [];
    this._load();
  }

  _validHome(kind, home) {
    if (typeof home !== 'string' || !path.isAbsolute(home)) return false;
    if (path.dirname(path.resolve(home)) !== path.resolve(this.home)) return false;   // phải là con trực tiếp của thư mục người dùng
    const base = path.basename(home);
    return kind === 'codex' ? /^\.codex(-[a-z0-9][a-z0-9-]{0,31})?$/.test(base) : /^\.agy-[a-z0-9][a-z0-9-]{0,31}$/.test(base);
  }

  _load() {
    let raw = null;
    try { raw = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { raw = null; }
    if (raw && Array.isArray(raw.profiles)) {
      const seen = new Set();
      for (const p of raw.profiles.slice(0, MAX_PROFILES)) {
        if (!p || !KINDS.includes(p.kind) || typeof p.name !== 'string' || !NAME_RE.test(p.name)) continue;
        if (!this._validHome(p.kind, p.home)) continue;
        const id = `${p.kind}:${p.name}`;
        if (seen.has(id)) continue;
        seen.add(id);
        this.profiles.push({ id, kind: p.kind, name: p.name, home: path.resolve(p.home), createdAt: Number(p.createdAt) || Date.now() });
      }
      return;
    }
    this._seed();
  }

  /** Các ~/.codex-* hoặc ~/.agy-* đã có trên máy (chỉ xem tên thư mục). */
  _existing(prefix) {
    try {
      const lead = `.${prefix}-`;
      return fs.readdirSync(this.home)
        .filter(n => n.startsWith(lead) && NAME_RE.test(n.slice(lead.length)) && isDir(path.join(this.home, n)))
        .map(n => n.slice(prefix.length + 2))
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    } catch { return []; }
  }

  /** Lần đầu: nạp các ~/.codex-* / ~/.agy-* có sẵn; nếu chưa có thì tạo Codex "default" và Antigravity account1..3. */
  _seed() {
    const now = Date.now();
    let codex = this._existing('codex');
    if (!codex.length) codex = [...DEFAULT_CODEX];
    for (const name of codex.slice(0, MAX_PROFILES)) {
      this.profiles.push({ id: `codex:${name}`, kind: 'codex', name, home: dirFor('codex', name, this.home), createdAt: now });
    }
    let agy = this._existing('agy');
    if (!agy.length) agy = Array.from({ length: DEFAULT_AGY_COUNT }, (_, i) => `account${i + 1}`);
    for (const name of agy.slice(0, MAX_PROFILES - this.profiles.length)) {
      const home = dirFor('agy', name, this.home);
      try { scaffoldAgy(home); } catch { /* thư mục chỉ cần khi đăng nhập */ }
      this.profiles.push({ id: `agy:${name}`, kind: 'agy', name, home, createdAt: now });
    }
    this._save();
  }

  _save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, profiles: this.profiles }, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }

  get(id) {
    const p = this.profiles.find(x => x.id === id);
    if (!p) throw new Error('Không tìm thấy profile.');
    return p;
  }

  /** Trạng thái hiển thị; chỉ kiểm tra file đăng nhập CÓ tồn tại, không đọc nội dung. */
  describe(p) {
    const base = { id: p.id, kind: p.kind, kindLabel: LABEL[p.kind], name: p.name, home: p.home, exists: isDir(p.home) };
    if (p.kind === 'codex') {
      const cfg = readCodexConfig(p.home);
      return { ...base, loggedIn: exists(path.join(p.home, 'auth.json')), defaults: { model: cfg.model || '', effort: cfg.model_reasoning_effort || '', speed: cfg.service_tier === 'fast' || cfg.service_tier === 'priority' } };
    }
    return { ...base, loggedIn: exists(path.join(p.home, 'AppData', 'Roaming', 'antigravity', 'credential-user-scope')), defaults: { model: '', effort: '', speed: false } };
  }

  list() { return this.profiles.map(p => this.describe(p)); }

  add(kind, rawName) {
    if (!KINDS.includes(kind)) throw new Error('Loại CLI không hợp lệ.');
    const name = safeName(rawName);
    const id = `${kind}:${name}`;
    if (this.profiles.some(p => p.id === id)) throw new Error('Đã có profile cùng tên.');
    if (this.profiles.length >= MAX_PROFILES) throw new Error(`Tối đa ${MAX_PROFILES} profile.`);
    const home = dirFor(kind, name, this.home);
    fs.mkdirSync(home, { recursive: true });
    if (kind === 'agy') scaffoldAgy(home);
    const p = { id, kind, name, home, createdAt: Date.now() };
    this.profiles.push(p);
    this._save();
    return this.describe(p);
  }

  /** Gỡ khỏi danh sách; KHÔNG xoá thư mục (tài khoản đã đăng nhập vẫn còn, thêm lại cùng tên là dùng tiếp). */
  remove(id) {
    const idx = this.profiles.findIndex(p => p.id === id);
    if (idx === -1) throw new Error('Không tìm thấy profile.');
    this.profiles.splice(idx, 1);
    this._save();
    return { ok: true };
  }
}

module.exports = { CliProfileStore, envFor, safeName, readCodexConfig, dirFor, KINDS, DEFAULT_CODEX, LABEL };

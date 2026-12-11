'use strict';
/**
 * Hồ sơ (profile) cho Codex CLI, Antigravity CLI (agy) và OpenCode CLI. Mỗi profile = MỘT thư mục riêng trong thư mục
 * người dùng, đăng nhập một tài khoản riêng:
 *   - codex:    CODEX_HOME=~/.codex-<tên>   (auth.json, config.toml, models_cache.json, sessions/…)
 *   - agy:      USERPROFILE/HOME/APPDATA/LOCALAPPDATA trỏ vào ~/.agy-<tên> + SSH_TTY (xem AGY_FILE_STORE): mặc định agy lưu
 *               đăng nhập ở MỘT mục dùng chung của Windows Credential Manager nên mọi profile thành cùng một tài khoản.
 *   - opencode: XDG_DATA_HOME/XDG_CONFIG_HOME/XDG_STATE_HOME/XDG_CACHE_HOME trỏ vào ~/.opencode-<tên>/{.local/share,.config,…}
 *               (OpenCode v2 lưu đăng nhập trong opencode.db của thư mục dữ liệu). Profile đặc biệt "default" (thư mục
 *               ~/.opencode) KHÔNG đổi biến nào ⇒ dùng đúng cấu hình/đăng nhập OpenCode sẵn có của máy.
 * Danh sách profile lưu ở userData (NGOÀI project). Ứng dụng KHÔNG BAO GIỜ đọc nội dung file đăng nhập
 * (auth.json, credential, opencode.db…): chỉ kiểm tra file có tồn tại hay không; với OpenCode và agy, trạng thái đăng
 * nhập do chính CLI trả lời (`opencode auth list`: CHỈ giữ tên integration + số tài khoản; `agy login --status`: email
 * đã che bớt), CliService ghi vào bộ nhớ.
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const KINDS = Object.freeze(['codex', 'agy', 'opencode']);
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const DEFAULT_CODEX = Object.freeze(['default']);
const DEFAULT_AGY_COUNT = 3;
const MAX_PROFILES = 40;
const LABEL = { codex: 'Codex CLI', agy: 'Antigravity CLI', opencode: 'OpenCode CLI' };
/** Tên profile OpenCode dùng cấu hình sẵn có của máy (thư mục ~/.opencode, không đổi biến XDG). */
const OPENCODE_SYSTEM = 'default';
const OPENCODE_SYSTEM_DIR = '.opencode';

function dirFor(kind, name, home) {
  return path.join(home, `.${kind}-${name}`);
}
/** Profile OpenCode "default": chạy với cấu hình OpenCode thật của máy. */
function isSystemOpencode(profile) {
  return !!profile && profile.kind === 'opencode' && path.basename(String(profile.home || '')) === OPENCODE_SYSTEM_DIR;
}
/** Thư mục dữ liệu OpenCode (chứa opencode.db / auth.json) của một profile. */
function opencodeDataDir(profile, baseEnv = process.env) {
  if (isSystemOpencode(profile)) {
    const xdg = baseEnv.XDG_DATA_HOME;
    return path.join(xdg && path.isAbsolute(xdg) ? xdg : path.join(path.dirname(profile.home), '.local', 'share'), 'opencode');
  }
  return path.join(profile.home, '.local', 'share', 'opencode');
}
/**
 * agy không có tuỳ chọn chọn nơi lưu đăng nhập, nhưng trong phiên SSH nó lưu token ra tệp dưới thư mục nhà (~/.gemini/…)
 * thay vì Credential Manager ("Using file-based token storage because SSH session detected", agy 1.5.29).
 * SSH_TTY là dấu hiệu SSH ít ảnh hưởng tới các công cụ khác nhất.
 */
const AGY_FILE_STORE = Object.freeze({ SSH_TTY: 'amee' });
/** Tên người dùng gõ → tên thư mục an toàn: bỏ dấu, ký tự khác chữ/số thành "-" ("Công việc" → "cong-viec"). */
function safeName(raw) {
  const name = String(raw == null ? '' : raw).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 32).replace(/-+$/, '');
  if (!NAME_RE.test(name)) throw new Error('Tên profile cần có ít nhất một chữ cái hoặc chữ số.');
  return name;
}
function exists(p) { try { fs.accessSync(p); return true; } catch { return false; } }
function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }

/** Biến môi trường để chạy CLI dưới profile này. Không đụng tới biến khác. */
function envFor(profile, baseEnv = process.env) {
  const env = { ...baseEnv };
  if (profile.kind === 'codex') {
    env.CODEX_HOME = profile.home;
  } else if (profile.kind === 'opencode') {
    if (!isSystemOpencode(profile)) {
      env.XDG_DATA_HOME = path.join(profile.home, '.local', 'share');
      env.XDG_CONFIG_HOME = path.join(profile.home, '.config');
      env.XDG_STATE_HOME = path.join(profile.home, '.local', 'state');
      env.XDG_CACHE_HOME = path.join(profile.home, '.cache');
    }
  } else {
    env.USERPROFILE = profile.home;
    env.HOME = profile.home;
    env.APPDATA = path.join(profile.home, 'AppData', 'Roaming');
    env.LOCALAPPDATA = path.join(profile.home, 'AppData', 'Local');
    Object.assign(env, AGY_FILE_STORE);
  }
  return env;
}

/** Khung thư mục tối thiểu cho một profile agy (giống cấu trúc ~/.agy-accountN có sẵn). */
function scaffoldAgy(home) {
  for (const sub of ['.gemini', path.join('AppData', 'Local'), path.join('AppData', 'Roaming')]) {
    fs.mkdirSync(path.join(home, sub), { recursive: true });
  }
}

/** Khung thư mục cho một profile OpenCode riêng. */
function scaffoldOpencode(home) {
  for (const sub of [path.join('.local', 'share'), '.config']) fs.mkdirSync(path.join(home, sub), { recursive: true });
}

/**
 * Cấu hình cho profile Codex do người dùng thêm: toàn quyền ("yolo": không hỏi duyệt, không sandbox) và lưu đăng nhập
 * bằng tệp trong chính thư mục profile. Chỉ đặt ba khoá này ở phần đầu file, giữ nguyên mọi dòng khác.
 */
const CODEX_YOLO = Object.freeze({ approval_policy: 'never', sandbox_mode: 'danger-full-access', cli_auth_credentials_store: 'file' });
function withCodexYolo(text) {
  const src = String(text || '').replace(/^\uFEFF/, '');
  const eol = src.includes('\r\n') ? '\r\n' : '\n';
  const lines = src ? src.split(/\r?\n/) : [];
  const table = lines.findIndex(l => /^\s*\[\[?[^\[\]]+\]\]?\s*(#.*)?$/.test(l));
  const end = table === -1 ? lines.length : table;
  const missing = [];
  for (const [key, value] of Object.entries(CODEX_YOLO)) {
    const line = `${key} = "${value}"`;
    const at = lines.findIndex((l, i) => i < end && new RegExp(`^\\s*${key}\\s*=`).test(l));
    if (at === -1) missing.push(line); else lines[at] = line;
  }
  const out = [...missing, ...lines].join(eol);
  return out.endsWith(eol) ? out : out + eol;
}
/** Ghi nguyên tử config.toml của profile; đã đúng thì không đụng tới. */
function ensureCodexYolo(home) {
  const file = path.join(home, 'config.toml');
  let before = '';
  try { before = fs.readFileSync(file, 'utf8'); } catch (err) { if (err.code !== 'ENOENT') throw err; }
  const after = withCodexYolo(before);
  if (after === before) return;
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, after, 'utf8');
  fs.renameSync(tmp, file);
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
    this._auth = new Map();   // id → {loggedIn, accounts:[tên integration], at} (chỉ trong bộ nhớ)
    this._seeded = [];
    this._load();
  }

  _validHome(kind, home) {
    if (typeof home !== 'string' || !path.isAbsolute(home)) return false;
    if (path.dirname(path.resolve(home)) !== path.resolve(this.home)) return false;   // phải là con trực tiếp của thư mục người dùng
    const base = path.basename(home);
    if (kind === 'codex') return /^\.codex(-[a-z0-9][a-z0-9-]{0,31})?$/.test(base);
    if (kind === 'opencode') return /^\.opencode(-[a-z0-9][a-z0-9-]{0,31})?$/.test(base);
    return /^\.agy-[a-z0-9][a-z0-9-]{0,31}$/.test(base);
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
      // File cũ (trước khi có OpenCode) không có "seeded": coi như đã nạp codex + agy, nạp thêm loại mới một lần.
      this._seeded = Array.isArray(raw.seeded) ? raw.seeded.filter(k => KINDS.includes(k)) : ['codex', 'agy'];
      const missing = KINDS.filter(k => !this._seeded.includes(k));
      if (missing.length) {
        for (const k of missing) this._seedKind(k);
        try { this._save(); } catch { /* userData chỉ đọc: thử lại lần sau */ }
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

  /**
   * Lần đầu: nạp các ~/.codex-* / ~/.agy-* / ~/.opencode-* có sẵn; nếu chưa có thì tạo Codex "default",
   * Antigravity account1..3. OpenCode luôn có profile "default" = cấu hình OpenCode sẵn có của máy.
   */
  _seed() {
    for (const k of KINDS) this._seedKind(k);
    this._save();
  }
  _seedKind(kind) {
    const now = Date.now();
    const push = (name, home) => {
      const id = `${kind}:${name}`;
      if (this.profiles.length >= MAX_PROFILES || this.profiles.some(p => p.id === id)) return;
      this.profiles.push({ id, kind, name, home, createdAt: now });
    };
    if (kind === 'codex') {
      let codex = this._existing('codex');
      if (!codex.length) codex = [...DEFAULT_CODEX];
      for (const name of codex) push(name, dirFor('codex', name, this.home));
    } else if (kind === 'agy') {
      let agy = this._existing('agy');
      if (!agy.length) agy = Array.from({ length: DEFAULT_AGY_COUNT }, (_, i) => `account${i + 1}`);
      for (const name of agy) {
        const home = dirFor('agy', name, this.home);
        try { scaffoldAgy(home); } catch { /* thư mục chỉ cần khi đăng nhập */ }
        push(name, home);
      }
    } else if (kind === 'opencode') {
      // KHÔNG tạo thư mục ~/.opencode: profile này chỉ là "không đổi biến môi trường".
      push(OPENCODE_SYSTEM, path.join(this.home, OPENCODE_SYSTEM_DIR));
      for (const name of this._existing('opencode')) if (name !== OPENCODE_SYSTEM) push(name, dirFor('opencode', name, this.home));
    }
    if (!this._seeded.includes(kind)) this._seeded.push(kind);
  }

  _save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, seeded: this._seeded, profiles: this.profiles }, null, 2), 'utf8');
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
    if (p.kind === 'opencode') {
      const data = opencodeDataDir(p);
      const auth = this._auth.get(p.id);
      const system = isSystemOpencode(p);
      return {
        ...base,
        home: system ? data : p.home,
        exists: system ? isDir(data) : base.exists,
        system,
        // v1 lưu auth.json; v2 lưu trong opencode.db ⇒ dựa vào kết quả `auth list` (CliService.refreshAuth) khi đã có.
        loggedIn: auth ? auth.loggedIn : exists(path.join(data, 'auth.json')),
        accounts: auth ? auth.accounts.slice() : undefined,
        defaults: { model: '', effort: '', speed: false }
      };
    }
    // Tệp credential-user-scope chỉ là dấu hiệu "từng dùng kho chung", không nói lên profile này đã đăng nhập hay chưa.
    const auth = this._auth.get(p.id);
    return { ...base, loggedIn: !!auth && auth.loggedIn, accounts: auth ? auth.accounts.slice() : undefined, defaults: { model: '', effort: '', speed: false } };
  }

  /** Ghi trạng thái đăng nhập OpenCode/agy do chính CLI trả lời (tên integration hoặc email đã che, tối đa 10). */
  setAuth(id, info) {
    if (!this.profiles.some(p => p.id === id)) return;
    if (!info) { this._auth.delete(id); return; }
    const accounts = (Array.isArray(info.accounts) ? info.accounts : []).map(a => String(a).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 60)).filter(Boolean).slice(0, 10);
    this._auth.set(id, { loggedIn: info.loggedIn === true, accounts, at: Date.now() });
  }
  authAge(id) { const a = this._auth.get(id); return a ? Date.now() - a.at : Infinity; }

  list() { return this.profiles.map(p => this.describe(p)); }

  /** Thư mục ~/.codex-* / ~/.agy-* / ~/.opencode-* có sẵn trên máy nhưng chưa nằm trong danh sách (thêm lại bằng một lần bấm). */
  available() {
    return KINDS.flatMap(kind => this._existing(kind).filter(name => !this.profiles.some(p => p.id === `${kind}:${name}`)).map(name => ({ kind, name })));
  }

  add(kind, rawName) {
    if (!KINDS.includes(kind)) throw new Error('Loại CLI không hợp lệ.');
    const name = safeName(rawName);
    const id = `${kind}:${name}`;
    if (this.profiles.some(p => p.id === id)) throw new Error(`Đã có profile cùng tên (${name}).`);
    if (this.profiles.length >= MAX_PROFILES) throw new Error(`Tối đa ${MAX_PROFILES} profile.`);
    const home = dirFor(kind, name, this.home);
    fs.mkdirSync(home, { recursive: true });
    if (kind === 'codex') ensureCodexYolo(home);
    if (kind === 'agy') scaffoldAgy(home);
    if (kind === 'opencode') scaffoldOpencode(home);
    const p = { id, kind, name, home, createdAt: Date.now() };
    this.profiles.push(p);
    this._save();
    return this.describe(p);
  }

  /** Gỡ khỏi danh sách; KHÔNG xoá thư mục (tài khoản đã đăng nhập vẫn còn, thêm lại cùng tên là dùng tiếp). */
  remove(id) {
    const idx = this.profiles.findIndex(p => p.id === id);
    if (idx === -1) throw new Error('Không tìm thấy profile.');
    this._auth.delete(this.profiles[idx].id);
    this.profiles.splice(idx, 1);
    this._save();
    return { ok: true };
  }
}

module.exports = { CliProfileStore, envFor, safeName, withCodexYolo, AGY_FILE_STORE, readCodexConfig, dirFor, isSystemOpencode, opencodeDataDir, KINDS, DEFAULT_CODEX, LABEL, OPENCODE_SYSTEM };

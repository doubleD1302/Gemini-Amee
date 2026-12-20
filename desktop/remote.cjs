'use strict';
/**
 * Điều khiển từ xa cho điện thoại (web app) qua mạng LAN.
 *  - TẮT mặc định; người dùng bật trong Cài đặt. Lắng nghe 0.0.0.0:<cổng> chỉ khi bật.
 *  - Ghép nối bằng mã ngẫu nhiên 32 byte (khác token của extension), lưu ở userData. Link ghép nối đặt mã sau dấu `#`
 *    (không gửi lên server/không vào log); trang lưu mã vào localStorage rồi xoá khỏi thanh địa chỉ và gửi bằng header
 *    `Authorization: Bearer`. Sai mã nhiều lần ⇒ khoá IP một lúc. Đổi mã ⇒ mọi điện thoại cũ mất quyền ngay.
 *  - Trang tĩnh (desktop/remote-ui/) không chứa dữ liệu; mọi dữ liệu qua /api/* có xác thực. CSP chặt, không CORS.
 *  - Quyền từ xa: xem trạng thái, giao việc/trả lời/duyệt/từ chối/dừng phiên Agent và phiên CLI.
 *    KHÔNG: đổi cài đặt, đổi thư mục dự án, thêm/gỡ/đăng nhập profile, đọc file tuỳ ý, ghi file trực tiếp.
 */
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { EventEmitter } = require('node:events');

const UI_FILES = Object.freeze({
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/app.css': ['app.css', 'text/css; charset=utf-8'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml']
});
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const MAX_BODY = 200_000;
const MAX_STREAMS = 8;
const FAIL_LIMIT = 10;
const FAIL_WINDOW_MS = 60_000;
const LOCK_MS = 5 * 60_000;
const SID_RE = /^[a-z0-9_-]{1,40}$/i;
const PID_RE = /^(codex|agy|opencode):[a-z0-9][a-z0-9-]{0,31}$/;

function newToken() { return crypto.randomBytes(32).toString('base64url'); }
function loadOrCreateToken(file) {
  try {
    const t = JSON.parse(fs.readFileSync(file, 'utf8')).token;
    if (typeof t === 'string' && /^[A-Za-z0-9_-]{40,}$/.test(t)) return t;
  } catch { /* tạo mới */ }
  return saveToken(file, newToken());
}
function saveToken(file, token) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify({ token }), 'utf8');
  fs.renameSync(tmp, file);
  return token;
}
/** Địa chỉ IPv4 trong mạng (LAN, Tailscale…) để điện thoại truy cập. */
function lanAddresses(ifaces = os.networkInterfaces()) {
  const out = [];
  for (const [name, list] of Object.entries(ifaces || {})) {
    for (const a of list || []) {
      const fam = typeof a.family === 'number' ? (a.family === 4 ? 'IPv4' : 'IPv6') : a.family;
      if (fam !== 'IPv4' || a.internal || /^169\.254\./.test(a.address)) continue;
      out.push({ name, address: a.address });
    }
  }
  // Ưu tiên mạng nhà/văn phòng thông dụng.
  const rank = ip => (/^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : /^100\./.test(ip) ? 3 : 4);
  return out.sort((x, y) => rank(x.address) - rank(y.address));
}

class RemoteServer extends EventEmitter {
  /**
   * @param {{ token: string, port: number, host?: string, uiDir: string, controller: object }} opts
   * controller: state(), agent(sid), agentStart(sid,text), agentReply(sid,text), agentApprove(sid,id,decision,reason), agentCancel(sid),
   *             cli(sid), cliSend(sid,prompt,opts), cliCancel(sid), cliReset(sid), cliModels(pid), cliQuota(pid,refresh)
   */
  constructor(opts) {
    super();
    this.token = opts.token;
    this.port = opts.port;
    this.host = opts.host || '0.0.0.0';
    this.uiDir = opts.uiDir;
    this.controller = opts.controller;
    this.server = null;
    this.streams = new Set();
    this.fails = new Map();
    this._heartbeat = null;
    this.error = '';
  }
  isRunning() { return !!(this.server && this.server.listening); }

  start() {
    if (this.isRunning()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => { this.handle(req, res).catch(err => this._fail(res, err)); });
      server.headersTimeout = 15_000;
      server.requestTimeout = 0;            // luồng sự kiện giữ kết nối lâu
      server.keepAliveTimeout = 5_000;
      server.once('error', err => { this.error = err.code === 'EADDRINUSE' ? `Cổng ${this.port} đang bị dùng.` : err.message; reject(err); });
      server.listen(this.port, this.host, () => {
        this.server = server;
        this.error = '';
        this._heartbeat = setInterval(() => { for (const s of this.streams) this._write(s, ': ping\n\n'); }, 20_000);
        if (this._heartbeat.unref) this._heartbeat.unref();
        resolve();
      });
    });
  }
  stop() {
    clearInterval(this._heartbeat);
    this._heartbeat = null;
    for (const s of this.streams) { try { s.end(); } catch { /* ignore */ } }
    this.streams.clear();
    const srv = this.server;
    this.server = null;
    if (!srv) return Promise.resolve();
    return new Promise(resolve => { srv.close(() => resolve()); if (srv.closeAllConnections) srv.closeAllConnections(); });
  }
  /** Đổi mã: ngắt mọi luồng đang mở (điện thoại cũ mất quyền ngay). */
  setToken(token) {
    this.token = token;
    for (const s of this.streams) { try { s.end(); } catch { /* ignore */ } }
    this.streams.clear();
  }

  /** Đẩy sự kiện tới mọi điện thoại đang kết nối. */
  broadcast(type, payload) {
    if (!this.streams.size) return;
    const line = `data: ${JSON.stringify({ type, payload })}\n\n`;
    for (const s of this.streams) this._write(s, line);
  }
  _write(res, text) {
    try { res.write(text); } catch { this.streams.delete(res); }
  }

  /* ---------- HTTP ---------- */
  _headers(type) {
    return { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': CSP };
  }
  json(res, status, value) {
    if (res.headersSent) return;
    res.writeHead(status, this._headers('application/json; charset=utf-8'));
    res.end(JSON.stringify(value));
  }
  _fail(res, err) {
    const msg = String((err && err.message) || err || 'Lỗi').replace(/^Error: /, '').slice(0, 400);
    this.json(res, err && err.status ? err.status : 400, { error: msg });
  }
  async body(req) {
    const parts = []; let len = 0;
    for await (const chunk of req) {
      len += chunk.length;
      if (len > MAX_BODY) { const e = new Error('Nội dung quá lớn.'); e.status = 413; throw e; }
      parts.push(chunk);
    }
    if (!len) return {};
    try { const v = JSON.parse(Buffer.concat(parts).toString('utf8')); return v && typeof v === 'object' ? v : {}; }
    catch { const e = new Error('JSON không hợp lệ.'); e.status = 400; throw e; }
  }
  _ip(req) { return String((req.socket && req.socket.remoteAddress) || ''); }
  _locked(ip) {
    const f = this.fails.get(ip);
    return !!(f && f.lockedUntil && f.lockedUntil > Date.now());
  }
  _noteFail(ip) {
    const now = Date.now();
    const f = this.fails.get(ip) || { count: 0, since: now, lockedUntil: 0 };
    if (now - f.since > FAIL_WINDOW_MS) { f.count = 0; f.since = now; }
    f.count += 1;
    if (f.count >= FAIL_LIMIT) { f.lockedUntil = now + LOCK_MS; f.count = 0; f.since = now; }
    this.fails.set(ip, f);
    if (this.fails.size > 500) this.fails.delete(this.fails.keys().next().value);
  }
  _authorized(req) {
    const given = String(req.headers.authorization || '');
    const want = `Bearer ${this.token}`;
    return given.length === want.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want));
  }

  async handle(req, res) {
    const url = new URL(req.url, 'http://remote.local');
    const route = url.pathname;
    // Trang tĩnh: không chứa dữ liệu, không cần mã.
    if (req.method === 'GET' && UI_FILES[route]) {
      const [file, type] = UI_FILES[route];
      let data;
      try { data = fs.readFileSync(path.join(this.uiDir, file)); } catch { return this.json(res, 404, { error: 'Không có giao diện.' }); }
      res.writeHead(200, this._headers(type));
      return res.end(data);
    }
    if (!route.startsWith('/api/')) return this.json(res, 404, { error: 'Không tìm thấy.' });
    const ip = this._ip(req);
    if (this._locked(ip)) return this.json(res, 429, { error: 'Sai mã quá nhiều lần. Thử lại sau vài phút.' });
    if (!this._authorized(req)) { this._noteFail(ip); return this.json(res, 401, { error: 'Mã ghép nối không đúng hoặc đã bị đổi.' }); }
    // Chống gửi chéo nguồn: nếu trình duyệt có gửi Origin thì phải cùng host.
    const origin = req.headers.origin;
    if (origin && req.method !== 'GET') {
      let ok = false;
      try { ok = new URL(origin).host === req.headers.host; } catch { ok = false; }
      if (!ok) return this.json(res, 403, { error: 'Nguồn yêu cầu không hợp lệ.' });
    }
    const c = this.controller;
    const parts = route.split('/').filter(Boolean);   // ['api', ...]
    const m = req.method;

    if (m === 'GET' && route === '/api/state') return this.json(res, 200, await c.state());
    if (m === 'GET' && route === '/api/events') return this._openStream(req, res);

    if (parts[1] === 'agent' && parts[2]) {
      const sid = parts[2];
      if (!SID_RE.test(sid)) return this.json(res, 400, { error: 'Phiên không hợp lệ.' });
      const action = parts[3] || '';
      if (m === 'GET' && !action) return this.json(res, 200, await c.agent(sid));
      if (m === 'POST') {
        const b = await this.body(req);
        const text = typeof b.text === 'string' ? b.text.slice(0, 20_000) : '';
        if (action === 'start') return this.json(res, 200, await c.agentStart(sid, text));
        if (action === 'reply') {
          const result = typeof b.replyTo === 'string' ? await c.agentReply(sid, text, b.replyTo) : await c.agentReply(sid, text);
          return this.json(res, 200, result);
        }
        if (action === 'cancel') return this.json(res, 200, await c.agentCancel(sid));
        if (action === 'approve') {
          const decision = b.decision === 'approve' ? 'approve' : b.decision === 'reject' ? 'reject' : '';
          if (!decision || typeof b.id !== 'string' || !b.id) return this.json(res, 400, { error: 'Thiếu quyết định duyệt.' });
          return this.json(res, 200, await c.agentApprove(sid, b.id.slice(0, 80), decision, typeof b.reason === 'string' ? b.reason.slice(0, 500) : ''));
        }
      }
    }
    if (parts[1] === 'cli' && parts[2]) {
      const sid = parts[2];
      if (!SID_RE.test(sid)) return this.json(res, 400, { error: 'Phiên không hợp lệ.' });
      const action = parts[3] || '';
      if (m === 'GET' && !action) return this.json(res, 200, await c.cli(sid));
      if (m === 'POST') {
        const b = await this.body(req);
        if (action === 'send') {
          const o = { profileId: String(b.profileId || ''), model: String(b.model || ''), effort: String(b.effort || ''), speed: b.speed === true, newThread: b.newThread === true };
          if (typeof b.replyTo === 'string') o.replyTo = b.replyTo;
          return this.json(res, 200, await c.cliSend(sid, typeof b.prompt === 'string' ? b.prompt.slice(0, 100_000) : '', o));
        }
        if (action === 'cancel') return this.json(res, 200, await c.cliCancel(sid));
        if (action === 'reset') return this.json(res, 200, await c.cliReset(sid));
      }
    }
    if (m === 'GET' && parts[1] === 'cli-profile' && parts[2] && PID_RE.test(decodeURIComponent(parts[2]))) {
      const pid = decodeURIComponent(parts[2]);
      if (parts[3] === 'models') return this.json(res, 200, await c.cliModels(pid));
      if (parts[3] === 'quota') return this.json(res, 200, await c.cliQuota(pid, url.searchParams.get('refresh') === '1'));
    }
    return this.json(res, 404, { error: 'Không tìm thấy.' });
  }

  _openStream(req, res) {
    if (this.streams.size >= MAX_STREAMS) return this.json(res, 429, { error: 'Quá nhiều thiết bị đang kết nối.' });
    res.writeHead(200, { ...this._headers('text/event-stream; charset=utf-8'), Connection: 'keep-alive' });
    if (res.flushHeaders) res.flushHeaders();
    this.streams.add(res);
    this._write(res, `data: ${JSON.stringify({ type: 'hello', payload: { at: Date.now() } })}\n\n`);
    const drop = () => this.streams.delete(res);
    req.on('close', drop);
    res.on('error', drop);
  }
}

/* ---------- rút gọn dữ liệu gửi điện thoại ---------- */
function clipText(s, n) { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n) + '\n… [đã rút gọn]' : s; }
/** Snapshot của AgentRunner → bản gọn cho điện thoại (bỏ bớt bước cũ, cắt diff/output dài). */
function liteAgent(snap, sid) {
  if (!snap) return null;
  return {
    sessionId: sid, id: snap.id || null, goal: snap.goal || '', status: snap.status, turn: snap.turn, maxTurns: snap.maxTurns,
    error: snap.error || '', question: snap.question || '', liveText: clipText(snap.liveText, 6000),
    choices: snap.choices || null,
    plan: snap.plan ? { items: (snap.plan.items || []).slice(0, 30).map(i => ({ text: clipText(i.text, 200), status: i.status })) } : null,
    policy: snap.policy || {},
    steps: (snap.steps || []).slice(-60).map(s => ({
      id: s.id, type: s.type, tool: s.tool || '', label: clipText(s.label, 300), summary: clipText(s.summary, 300),
      status: s.status || '', text: clipText(s.text, 4000), output: clipText(s.output, 1500)
    })),
    pending: (snap.pending || []).filter(p => p.source === 'agent').map(p => ({ id: p.id, tool: p.tool, label: clipText(p.label, 300), summary: clipText(p.summary, 300), kind: p.kind, diff: clipText(p.diff, 12_000) }))
  };
}

module.exports = { RemoteServer, loadOrCreateToken, saveToken, newToken, lanAddresses, liteAgent, CSP };

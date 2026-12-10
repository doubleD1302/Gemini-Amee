'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { normalizeFileDelivery, normalizeDelivered } = require('./delivery.cjs');

const VERSION = require('../package.json').version;
// Số giao thức giữa Amee ↔ extension; tăng khi hợp đồng đổi (2: tệp đính kèm trong job; 3: công cụ menu "+", uiAction, nhận tệp /v1/file). Extension gửi kèm header mỗi lần gọi.
const PROTOCOL = 6;
const VERSION_RE = /^[0-9A-Za-z.+-]{1,24}$/;
const DEFAULT_PORT = 47821;
const TERMINAL = new Set(['final', 'error', 'cancelled']);
// Công cụ của menu "+" trên Gemini Web mà Amee bật hộ trước khi gửi (khớp TOOL_DEFS trong extension/selectors.js).
const TOOL_IDS = ['search', 'image', 'video', 'music', 'canvas', 'deep_research', 'guided'];
const UPLOAD_TARGETS = ['drive', 'photos', 'notebook', 'code'];
/** '' = không công cụ nào (extension bỏ công cụ đang chọn). Mọi giá trị lạ → ''. */
function normalizeTool(t) { return typeof t === 'string' && TOOL_IDS.includes(t) ? t : ''; }

/** Một dòng văn bản hiển thị: bỏ ký tự điều khiển/ẩn, gộp khoảng trắng, cắt độ dài. */
function cleanLine(raw, max) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
/** Các bước suy nghĩ Gemini hiển thị (dữ liệu không tin cậy, chỉ để hiện chữ): ≤40 bước, mỗi bước ≤600 ký tự, bỏ trùng liền kề. */
function cleanThoughts(raw) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (const t of raw.slice(0, 80)) {
    const line = cleanLine(t, 600);
    if (line && out[out.length - 1] !== line) out.push(line);
  }
  return out.slice(-40);
}
/** Gợi ý bước tiếp theo của Gemini: { title ≤300, items ≤6 × ≤200 } hoặc null. */
function cleanSuggestions(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) return null;
  const items = [];
  for (const it of raw.items.slice(0, 12)) {
    const line = cleanLine(it, 200);
    if (line && !items.includes(line)) items.push(line);
  }
  if (!items.length) return null;
  return { title: cleanLine(raw.title, 300), items: items.slice(0, 6) };
}

function cleanModelText(raw, max = 80) {
  if (typeof raw !== 'string') return '';
  const s = raw.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s || s.includes('@')) return '';
  return s.slice(0, max);
}

function sameText(a, b) { return !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase(); }

function sanitizeThinkingLevels(list, current = '') {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    const label = cleanModelText(item && item.label, 40);
    if (!label || out.some(x => sameText(x.label, label))) continue;
    out.push({ label, description: cleanModelText(item.description, 120), selected: current ? sameText(label, current) : Boolean(item.selected) });
    if (out.length >= 8) break;
  }
  return out;
}

function sanitizeAvailableModels(list, currentLabel = '') {
  if (!Array.isArray(list)) return [];
  const curLower = String(currentLabel || '').toLowerCase();
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const label = cleanModelText(item.label || item.id, 80);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const id = cleanModelText(item.id, 80) || label;
    const description = cleanModelText(item.description, 160);
    const selected = curLower ? (key === curLower || (cleanModelText(item.id, 80) || '').toLowerCase() === curLower) : Boolean(item.selected);
    out.push({ id, label, description, selected });
    if (out.length >= 12) break;
  }
  return out;
}

// ID extension Chrome/Edge: 32 ký tự a–p. Origin của extension là chrome-extension://<id> (trang web không giả được header này).
const EXTENSION_ID_RE = /^[a-p]{32}$/;
const MAX_TRUSTED_EXTENSIONS = 5;
const MAX_RESULT_LENGTH = 200_000;
function resultPatch(status, text, code) {
  if (status === 'final' && text.length > MAX_RESULT_LENGTH) {
    return { status: 'error', answer: 'Phản hồi vượt giới hạn 200.000 ký tự. Hãy chia thành nhiều lượt ngắn.', code: 'response_too_long' };
  }
  return { status, answer: text.slice(0, MAX_RESULT_LENGTH), code };
}
const CLIENT_ID_RE = /^[A-Za-z0-9_-]{4,40}$/;
const CONV_BASE_RE = /^https:\/\/gemini\.google\.com\/(?:u\/\d+\/)?app\/[A-Za-z0-9_-]+/;
function cleanTrusted(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter(id => typeof id === 'string' && EXTENSION_ID_RE.test(id)))].slice(-MAX_TRUSTED_EXTENSIONS);
}
function cleanClientId(raw) { return typeof raw === 'string' && CLIENT_ID_RE.test(raw) ? raw : ''; }
function cleanBrowser(raw) { return raw === 'chrome' || raw === 'edge' ? raw : ''; }
function detectBrowser(headers = {}) {
  const ua = String(headers['user-agent'] || '');
  if (/\bEdg\//i.test(ua)) return 'edge';
  if (/\bChrome\//i.test(ua)) return 'chrome';
  return '';
}
function convKey(url) {
  const m = typeof url === 'string' && CONV_BASE_RE.exec(url);
  return m ? m[0].replace(/\/u\/\d+\//, '/') : '';
}

/** Token + cổng (+ các extension đã được người dùng cho phép ghép nối + trình duyệt gần nhất) được lưu lại để không phải ghép nối lại mỗi lần mở app. */
function loadOrCreateState(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (/^[0-9a-f]{64}$/i.test(s.token) && Number.isInteger(s.port) && s.port > 1024 && s.port < 65536) {
      return { token: s.token, port: s.port, trustedExtensions: cleanTrusted(s.trustedExtensions), lastBrowser: cleanBrowser(s.lastBrowser),
        ...(Number.isInteger(s.fallbackPort) && s.fallbackPort > 1024 && s.fallbackPort < 65536 ? { fallbackPort: s.fallbackPort } : {}) };
    }
  } catch { /* tạo mới */ }
  const state = { token: crypto.randomBytes(32).toString('hex'), port: DEFAULT_PORT, trustedExtensions: [], lastBrowser: '' };
  try {
    saveState(file, state);
  } catch { /* không lưu được thì vẫn chạy, chỉ phải ghép nối lại lần sau */ }
  return state;
}

/** Ghi lại token + cổng + extension tin cậy + trình duyệt đã ghép nối. */
function saveState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + crypto.randomUUID() + '.tmp';
  const data = JSON.stringify({
    token: state.token, port: state.port, trustedExtensions: cleanTrusted(state.trustedExtensions),
    ...(state.fallbackPort ? { fallbackPort: state.fallbackPort } : {}),
    ...(cleanBrowser(state.lastBrowser) ? { lastBrowser: cleanBrowser(state.lastBrowser) } : {})
  });
  try {
    fs.writeFileSync(tmp, data, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, file);
  } finally { fs.rmSync(tmp, { force: true }); }
}

class Bridge extends EventEmitter {
  constructor(opts = {}) {
    super();
    this.token = opts.token || crypto.randomBytes(32).toString('hex');
    this.preferredPort = opts.port === undefined ? 0 : opts.port;
    this.fallbackPort = opts.fallbackPort;
    this.dispatchTimeoutMs = opts.dispatchTimeoutMs ?? 45_000;
    // Chờ câu trả lời KHÔNG giới hạn thời gian (quyết định của người dùng 2026-12-10): Gemini suy nghĩ/viết lâu bao nhiêu
    // cũng chờ, người dùng tự bấm Dừng. Chỉ test mới truyền số để thử nhánh hết giờ.
    this.waitTimeoutMs = opts.waitTimeoutMs ?? Infinity;          // đã gửi, chưa có chữ nào (Gemini đang suy nghĩ)
    this.streamIdleTimeoutMs = opts.streamIdleTimeoutMs ?? Infinity; // đang stream mà đứng im
    this.modelActionTimeoutMs = opts.modelActionTimeoutMs ?? 18_000;
    this.maxAttempts = opts.maxAttempts ?? 2;
    this.jobs = [];
    this.nextId = 1;
    this.nextModelSeq = 0;
    this.lastSeen = 0;
    this.port = null;
    this.server = null;
    this.timer = null;
    this.extension = null;   // { version, protocol, seenAt } lần gần nhất extension tự báo; null = chưa thấy lần nào
    this.model = {
      desired: '',           // '' = tự động theo tab Gemini Web hiện tại; ngược lại là tên/preset người dùng chọn
      current: '',           // model thực tế đang hiển thị trên Gemini Web
      available: [],         // [{ id, label, description, selected }] đọc từ menu Gemini Web
      thinkingDesired: '',   // cấp độ tư duy Amee muốn ('' = theo trang)
      thinkingCurrent: '',   // cấp độ tư duy đang hiển thị trên Gemini Web ("Cao")
      thinkingLevels: [],    // [{ label, description, selected }] đọc từ menu con "Cấp độ tư duy"
      pendingAction: null,   // { id, type: 'switch' | 'scan' | 'thinking', target, dispatched, at }
      syncStatus: 'idle',    // 'idle' | 'syncing' | 'synced' | 'error'
      syncError: '',
      lastSyncAt: 0
    };
    this.onProposeWrite = null;
    this.onGetWorkspace = null;
    // Ghép nối tự động: extension chưa có token gọi POST /v1/pair; main hỏi người dùng (onPairRequest → true/false).
    // Extension đã được cho phép (theo ID) được cấp lại token không cần hỏi (ví dụ sau khi tải lại extension).
    this.onPairRequest = null;
    this.trustedExtensions = new Set(cleanTrusted(opts.trustedExtensions));
    this.pairPending = null;          // One consent dialog; reconnecting workers with the same ID share its result.
    this.pairDenied = new Map();      // ID → thời điểm hết thời gian chờ sau khi bị từ chối
    this.pairCooldownMs = opts.pairCooldownMs ?? 60_000;
    // Long-poll: extension gọi /v1/next?wait=ms; bridge giữ kết nối tới khi có job/lệnh model hoặc hết giờ.
    // Nhờ vậy job được nhận gần như tức thì thay vì chờ chu kỳ poll (trước đây trung bình ~400ms, tối đa 800ms).
    this.maxLongPollMs = opts.maxLongPollMs ?? 20_000;
    this.connectGraceMs = opts.connectGraceMs ?? 30_000;
    this.clientAffinityMs = opts.clientAffinityMs ?? 12_000;
    this.lastBrowser = cleanBrowser(opts.lastBrowser);
    this.clients = new Map();         // clientId → { seenAt, browser }
    this.sessionOwners = new Map();   // session → clientId (ghim phiên vào đúng tab đang chạy để trình duyệt thứ hai không giành job)
    this.convOwners = new Map();      // convKey → clientId
    this.waiters = new Set();   // { resolve, timer, clientId } đang chờ việc
    // Tệp Gemini tạo ra (ảnh/video/nhạc/tài liệu): extension POST byte thô lên /v1/file; main lưu (onReceiveFile) NGOÀI dự án.
    this.onReceiveFile = null;
    this.maxFileBytes = opts.maxFileBytes ?? 64 * 1024 * 1024;
    this.maxFilesPerJob = opts.maxFilesPerJob ?? 8;
    // Lệnh giao diện cho tab Gemini (mở bộ chọn Drive/Photos…): mỗi lúc một lệnh, hết hạn sau uiActionTimeoutMs.
    this.uiAction = null;      // { id, type: 'upload', target, dispatched, at }
    this.nextUiSeq = 0;
    this.uiActionTimeoutMs = opts.uiActionTimeoutMs ?? 15_000;
  }

  /** Ghi nhận tab/trình duyệt vừa gọi tới để ghim phiên và mở đúng trình duyệt khi người dùng bấm "Mở tab Gemini". */
  noteClient(rawClientId, headers = {}, now = Date.now()) {
    const b = detectBrowser(headers);
    if (b && b !== this.lastBrowser) {
      this.lastBrowser = b;
      this.emit('browser-detected', b);
    }
    for (const [id, info] of this.clients) {
      if (now - info.seenAt >= this.connectGraceMs) this.clients.delete(id);
    }
    const id = cleanClientId(rawClientId);
    if (id) {
      const prev = this.clients.get(id);
      this.clients.set(id, { seenAt: now, browser: b || (prev ? prev.browser : '') });
      while (this.clients.size > 16) this.clients.delete(this.clients.keys().next().value);
    }
    return id;
  }

  isClientAlive(clientId, now = Date.now()) {
    const id = cleanClientId(clientId);
    if (!id) return false;
    for (const w of this.waiters) if (w.clientId === id) return true;
    for (const j of this.jobs) if (j.dispatchedTo === id && ['dispatched', 'sent', 'streaming'].includes(j.status)) return true;
    const rec = this.clients.get(id);
    return !!(rec && now - rec.seenAt < this.clientAffinityMs);
  }

  activeClientCount(now = Date.now()) {
    const alive = new Set();
    for (const w of this.waiters) if (w.clientId) alive.add(w.clientId);
    for (const [id, info] of this.clients) if (now - info.seenAt < this.connectGraceMs) alive.add(id);
    return alive.size;
  }

  /** Tab chủ đang giữ phiên gần nhất còn sống (để tab thừa ở trình duyệt khác không ghi đè model thụ động). */
  primaryClientId(now = Date.now()) {
    const owners = [...this.sessionOwners.values(), ...this.convOwners.values()];
    for (let i = owners.length - 1; i >= 0; i--) {
      if (this.isClientAlive(owners[i], now)) return owners[i];
    }
    return '';
  }

  preferredBrowser(now = Date.now()) {
    const primary = this.primaryClientId(now);
    if (primary && this.clients.get(primary)?.browser) return this.clients.get(primary).browser;
    return this.lastBrowser || '';
  }

  bindJobClient(job, rawClientId, rawConvUrl) {
    const id = cleanClientId(rawClientId) || cleanClientId(job && job.dispatchedTo);
    if (!id || !job) return;
    if (job.session) {
      this.sessionOwners.delete(job.session);
      this.sessionOwners.set(job.session, id);
      while (this.sessionOwners.size > 12) this.sessionOwners.delete(this.sessionOwners.keys().next().value);
    }
    const ck = convKey(rawConvUrl || job.conversationUrl || job.expectConversation);
    if (ck) {
      this.convOwners.delete(ck);
      this.convOwners.set(ck, id);
      while (this.convOwners.size > 24) this.convOwners.delete(this.convOwners.keys().next().value);
    }
  }

  ownerForJob(job, now = Date.now()) {
    if (!job) return '';
    const ck = convKey(job.expectConversation);
    if (ck) {
      const cOwner = this.convOwners.get(ck);
      if (cOwner && this.isClientAlive(cOwner, now)) return cOwner;
    }
    if (job.session) {
      const sOwner = this.sessionOwners.get(job.session);
      if (sOwner && this.isClientAlive(sOwner, now)) return sOwner;
    }
    return '';
  }

  /** Lấy việc kế tiếp cho extension (job đang chờ, hoặc lệnh đồng bộ model). null = không có gì cho tab này. */
  takeNext(rawClientId = '', now = Date.now()) {
    const clientId = cleanClientId(rawClientId);
    const usageAction = this.takeUsage(clientId);
    if (usageAction) return { job: null, usageAction };
    const job = this.jobs.find(j => {
      if (j.status !== 'queued') return false;
      const owner = this.ownerForJob(j, now);
      if (owner && clientId && owner !== clientId) return false;
      return true;
    });
    if (job) {
      job.attempts++;
      job.dispatchedAt = now;
      job.dispatchedTo = clientId;
      // Mã thuê của lượt giao này: mọi kết quả phải mang đúng mã, nên một tab cũ nhận job trước khi bị giao lại không ghi đè được.
      this.setJob(job, { status: 'dispatched', lease: crypto.randomBytes(8).toString('hex'), claimed: false });
      return {
        job: {
          id: job.id,
          lease: job.lease,
          prompt: job.prompt,
          newChat: job.newChat,
          navigations: job.navigations,
          expectConversation: job.expectConversation,
          attachments: job.attachments,
          // Bản gửi kèm tệp .txt (prompt ngắn + tệp). Extension cũ bỏ qua trường này và gửi `prompt` đầy đủ như trước.
          ...(job.fileDelivery ? { fileDelivery: job.fileDelivery } : {}),
          sessionId: job.session,
          navigate: job.navigate,
          model: job.model || this.model.desired || '',
          thinking: this.model.thinkingDesired || '',
          tool: job.tool || '',
          ...(typeof job.personal === 'boolean' ? { personal: job.personal } : {})
        }
      };
    }
    const primary = this.primaryClientId(now);
    const blockedSecondary = !!(primary && clientId && primary !== clientId);
    const repair = this.uiAction?.type === 'selectors';
    // A long poll can outlive its content script across a reload. Redeliver
    // the same repair ID only to the same tab; apply/undo are idempotent.
    const owner = repair && this.uiAction.owner;
    const retry = owner && owner === clientId && now - this.uiAction.dispatchedAt >= 2500;
    if (!blockedSecondary && this.uiAction && (!owner || owner === clientId) && (!this.uiAction.dispatched || retry)) {
      if (repair) Object.assign(this.uiAction, { owner: clientId, dispatchedAt: now });
      this.uiAction.dispatched = true;
      return { job: null, uiAction: { id: this.uiAction.id, type: this.uiAction.type, target: this.uiAction.target } };
    }
    if (!blockedSecondary && this.model.pendingAction && !this.model.pendingAction.dispatched) {
      this.model.pendingAction.dispatched = true;
      return { job: null, modelAction: { id: this.model.pendingAction.id, type: this.model.pendingAction.type, target: this.model.pendingAction.target } };
    }
    return null;
  }

  /** Có việc mới: đánh thức các long-poll đang chờ (ưu tiên đúng tab đang giữ phiên nếu có). */
  wakeWaiters() {
    if (!this.waiters.size) return;
    for (const w of [...this.waiters]) {
      const next = this.takeNext(w.clientId);
      if (!next) continue;
      this.waiters.delete(w);
      clearTimeout(w.timer);
      w.resolve(next);
    }
  }

  /** Chờ việc tối đa ms; trả về { job: null } khi hết giờ hoặc client ngắt kết nối. */
  waitForNext(ms, res, rawClientId = '') {
    const clientId = cleanClientId(rawClientId);
    return new Promise(resolve => {
      const w = { resolve, timer: null, clientId };
      const done = value => { if (!this.waiters.has(w)) return; this.waiters.delete(w); clearTimeout(w.timer); resolve(value); };
      w.timer = setTimeout(() => done({ job: null }), ms);
      if (w.timer.unref) w.timer.unref();
      this.waiters.add(w);
      // res 'close' = client ngắt kết nối sớm (hoặc response đã xong).
      if (res) res.once('close', () => done({ job: null }));
    });
  }
  async start() {
    if (this.server) return;
    const listen = port => new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => this.handle(req, res));
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => { server.removeListener('error', reject); resolve(server); });
    });
    for (const port of new Set([this.fallbackPort, this.preferredPort, 0])) {
      if (port === undefined) continue;
      try { this.server = await listen(port); break; }
      catch (err) { if (err.code !== 'EADDRINUSE' || port === 0) throw err; }
    }
    this.port = this.server.address().port;
    this.portFallback = this.preferredPort !== 0 && this.port !== this.preferredPort;
    this.timer = setInterval(() => this.sweep(), 5000);
    if (this.timer.unref) this.timer.unref();
  }
  async stop() {
    this.usageRequest?.finish({ error: 'offline' });
    this.uiAction?.finish?.(false);
    this.uiAction = null;
    this.emit('closing');
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    for (const w of [...this.waiters]) { clearTimeout(w.timer); this.waiters.delete(w); w.resolve({ job: null }); }
    if (!this.server) return;
    await new Promise(resolve => this.server.close(resolve));
    this.server = null;
  }
  /** So khớp phiên bản/giao thức extension: 'unknown' (chưa thấy), 'ok', 'outdated' (extension cũ), 'newer' (Amee cũ hơn extension). */
  extensionStatus() {
    if (!this.extension) return { status: 'unknown', version: '', protocol: 0 };
    const { version, protocol } = this.extension;
    return { status: protocol === PROTOCOL ? 'ok' : protocol < PROTOCOL ? 'outdated' : 'newer', version, protocol };
  }
  noteExtension(headers) {
    const v = String(headers['x-gps-extension-version'] || '');
    const p = parseInt(String(headers['x-gps-protocol'] || ''), 10);
    this.extension = { version: VERSION_RE.test(v) ? v : '', protocol: Number.isInteger(p) && p > 0 && p < 1000 ? p : 0, seenAt: Date.now() };
    this.noteClient('', headers);
  }
  info() {
    const browser = this.preferredBrowser();
    const competing = this.activeClientCount();
    return {
      url: `http://127.0.0.1:${this.port}`, connected: this.isConnected(), token: this.token,
      appVersion: VERSION, protocol: PROTOCOL, extension: this.extensionStatus(),
      ...(browser ? { browser } : {}),
      ...(competing > 1 ? { competingClients: competing } : {})
    };
  }

  // Một long-poll đang mở nghĩa là tab Gemini đang kết nối, dù lần gọi gần nhất đã lâu hơn 12 giây.
  // Khoảng hở cho phép giữa hai lần poll: tab nền bị Chrome bóp timer có thể trễ vài chục giây, đừng báo mất kết nối ngay.
  isConnected(now = Date.now()) { return this.waiters.size > 0 || (this.lastSeen > 0 && now - this.lastSeen < this.connectGraceMs); }

  modelState() {
    return {
      desired: this.model.desired,
      current: this.model.current,
      available: this.model.available.map(x => ({ ...x })),
      // Cấp độ tư duy (Gemini Web "Cấp độ tư duy": Thấp / Trung bình / Cao). '' = theo trang Gemini.
      thinkingDesired: this.model.thinkingDesired,
      thinkingCurrent: this.model.thinkingCurrent,
      thinkingLevels: this.model.thinkingLevels.map(x => ({ ...x })),
      syncStatus: this.model.syncStatus,
      syncError: this.model.syncError,
      lastSyncAt: this.model.lastSyncAt,
      connected: this.isConnected()
    };
  }

  /** Xếp một lệnh cho extension (ghi đè lệnh chưa giao cùng loại). */
  queueModelAction(type, target) {
    this.model.pendingAction = { id: `ma_${++this.nextModelSeq}`, type, target, dispatched: false, at: Date.now() };
    this.model.syncStatus = 'syncing';
    this.model.syncError = '';
  }

  /** Khi không còn lệnh nào chờ: nếu cấp độ tư duy Amee muốn khác trang → xếp lệnh đổi. */
  maybeQueueThinking() {
    const want = this.model.thinkingDesired;
    if (!want || this.model.pendingAction || !this.isConnected()) return false;
    const cur = this.model.thinkingCurrent;
    if (sameText(cur, want)) return false;
    // Không thấy cấp độ hiện tại lẫn danh sách cấp độ → model có thể không hỗ trợ tư duy.
    if (!cur && !this.model.thinkingLevels.length) return false;
    // Model hiện tại không có cấp độ này (danh sách đã biết) → không lặp lệnh vô ích.
    if (this.model.thinkingLevels.length && !this.model.thinkingLevels.some(l => sameText(l.label, want))) return false;
    this.queueModelAction('thinking', want);
    return true;
  }

  requestModelSwitch(target) {
    const clean = cleanModelText(target, 80);
    if (!clean || clean.toLowerCase() === 'auto') {
      this.model.desired = '';
      if (this.model.pendingAction && this.model.pendingAction.type === 'switch') this.model.pendingAction = null;
      this.model.syncStatus = this.model.current ? 'synced' : 'idle';
      this.model.syncError = '';
      this.emit('model', this.modelState());
      return this.modelState();
    }
    this.model.desired = clean;
    this.model.syncError = '';
    if (this.isConnected()) {
      if (this.model.current && sameText(this.model.current, clean)) {
        if (this.model.pendingAction && this.model.pendingAction.type === 'switch') this.model.pendingAction = null;
        this.model.syncStatus = 'synced';
        this.maybeQueueThinking();
      } else {
        this.queueModelAction('switch', clean);
      }
    } else {
      this.model.pendingAction = null;
      this.model.syncStatus = 'idle';
    }
    this.emit('model', this.modelState());
    this.wakeWaiters();
    return this.modelState();
  }

  /** Đổi cấp độ tư duy trên Gemini Web (Thấp / Trung bình / Cao). '' hoặc 'auto' = theo trang. */
  requestThinking(level) {
    const clean = cleanModelText(level, 40);
    if (!clean || clean.toLowerCase() === 'auto') {
      this.model.thinkingDesired = '';
      if (this.model.pendingAction && this.model.pendingAction.type === 'thinking') this.model.pendingAction = null;
      this.emit('model', this.modelState());
      return this.modelState();
    }
    this.model.thinkingDesired = clean;
    this.model.syncError = '';
    if (this.isConnected()) {
      if (this.model.thinkingCurrent && sameText(this.model.thinkingCurrent, clean)) {
        if (this.model.pendingAction && this.model.pendingAction.type === 'thinking') this.model.pendingAction = null;
        if (!this.model.pendingAction) this.model.syncStatus = 'synced';
      } else if (!this.model.pendingAction || this.model.pendingAction.type !== 'switch') {
        // Đang chờ đổi model thì để lệnh đổi model chạy trước; cấp độ tư duy được xếp sau khi model đổi xong.
        this.queueModelAction('thinking', clean);
      }
    }
    this.emit('model', this.modelState());
    this.wakeWaiters();
    return this.modelState();
  }

  requestModelScan() {
    this.queueModelAction('scan', '');
    this.emit('model', this.modelState());
    this.wakeWaiters();
    return this.modelState();
  }

  markSelected() {
    const cur = this.model.current;
    if (cur && this.model.available.length) this.model.available = this.model.available.map(x => ({ ...x, selected: sameText(x.id, cur) || sameText(x.label, cur) }));
    const th = this.model.thinkingCurrent;
    if (th && this.model.thinkingLevels.length) this.model.thinkingLevels = this.model.thinkingLevels.map(x => ({ ...x, selected: sameText(x.label, th) }));
  }

  /** Model/cấp độ tư duy đang hiển thị trên trang (đọc thụ động, không mở menu). */
  notePassiveModel(rawCurrent, rawThinking) {
    const cm = cleanModelText(rawCurrent, 80);
    if (!cm) return;
    const prevCurrent = this.model.current;
    // Không rõ cấp độ: giữ cấp độ cũ nếu vẫn là model đó, đổi model thì cấp độ cũ không còn đúng.
    const th = rawThinking === undefined ? (prevCurrent && cm !== prevCurrent ? '' : this.model.thinkingCurrent) : cleanModelText(rawThinking, 40);
    const prevThinking = this.model.thinkingCurrent;
    if (cm === prevCurrent && th === prevThinking) return;

    this.model.current = cm;
    this.model.thinkingCurrent = th;
    this.model.lastSyncAt = Date.now();
    // Đổi sang model khác trên Gemini Web (ví dụ chuyển sang Tự động không có cấp độ tư duy) → xoá danh sách cấp độ cũ để tránh chọn nhầm.
    if (prevCurrent && cm !== prevCurrent) this.model.thinkingLevels = [];
    this.markSelected();

    // Không có lệnh đang chờ → đồng bộ 2 chiều:
    // - Lần đầu tab Gemini kết nối mà Amee đã chọn sẵn model/cấp độ khác → xếp lệnh đổi sang lựa chọn của Amee.
    // - Đang dùng mà người dùng tự đổi trên tab Gemini Web → Amee đi theo Gemini Web.
    if (!this.model.pendingAction) {
      if (!prevCurrent && this.model.desired && !sameText(this.model.desired, cm)) {
        this.queueModelAction('switch', this.model.desired);
      } else {
        if (prevCurrent && this.model.desired && cm !== prevCurrent) this.model.desired = cm;
        if (prevThinking && this.model.thinkingDesired && th !== prevThinking) this.model.thinkingDesired = th;
        if (!prevThinking && th) this.maybeQueueThinking();
        if (!this.model.pendingAction) { this.model.syncStatus = 'synced'; this.model.syncError = ''; }
      }
    }
    this.emit('model', this.modelState());
    this.wakeWaiters();
  }

  applyModelReport(body = {}) {
    const actionId = cleanModelText(body.actionId, 40);
    const finished = this.model.pendingAction && (!actionId || this.model.pendingAction.id === actionId) ? this.model.pendingAction : null;
    if (!actionId || finished) this.model.pendingAction = null;
    const cur = cleanModelText(body.current, 80);
    if (cur) this.model.current = cur;
    if (typeof body.thinking === 'string') this.model.thinkingCurrent = cleanModelText(body.thinking, 40);
    if (Array.isArray(body.available) && body.available.length) this.model.available = sanitizeAvailableModels(body.available, this.model.current);
    if (Array.isArray(body.thinkingLevels)) {
      const sanitized = sanitizeThinkingLevels(body.thinkingLevels, this.model.thinkingCurrent);
      // Nếu thao tác thất bại tạm thời mà trên Gemini Web vẫn đang hiện cấp độ tư duy, đừng xoá trắng danh sách đã biết.
      if (sanitized.length || body.ok !== false || !this.model.thinkingCurrent) {
        this.model.thinkingLevels = sanitized;
      }
    }
    this.markSelected();
    this.model.lastSyncAt = Date.now();
    if (body.ok === false) {
      this.model.syncStatus = 'error';
      this.model.syncError = cleanModelText(body.error, 200) || 'Không đổi được model trên Gemini Web.';
      // Lệnh đổi cấp độ thất bại (hoặc model không có cấp độ tư duy) → thôi ép, đi theo trang để không lặp lại.
      if ((finished && finished.type === 'thinking') || (Array.isArray(body.thinkingLevels) && body.thinkingLevels.length === 0 && !this.model.thinkingCurrent)) {
        this.model.thinkingDesired = '';
      }
    } else {
      this.model.syncStatus = 'synced';
      this.model.syncError = '';
      if (this.model.desired && cur) {
        // Dùng đúng id/chữ hoa thường mà Gemini Web trả về
        const exactInWeb = this.model.available.find(x => sameText(x.id, cur) || sameText(x.label, cur));
        if (exactInWeb && !['gemini-pro', 'gemini-flash', 'gemini-thinking'].includes(this.model.desired)) this.model.desired = exactInWeb.id || exactInWeb.label;
      }
      // Model vừa đổi xong → giờ mới đặt cấp độ tư duy mong muốn (nếu khác).
      this.maybeQueueThinking();
    }
    this.emit('model', this.modelState());
    this.wakeWaiters();
    return this.modelState();
  }

  // Không bao giờ phát dữ liệu ảnh (base64) ra ngoài bridge/giao diện: chỉ số lượng.
  // Tệp ngữ cảnh .txt cũng vậy: chỉ phát số ký tự và cách gửi dự kiến.
  publicJob(job) {
    return {
      ...job, prompt: undefined, attachments: undefined, fileDelivery: undefined, lease: undefined, claimed: undefined, dispatchedTo: undefined,
      attachmentCount: (job.attachments || []).length,
      deliveryPlanned: job.fileDelivery ? 'file' : 'inline',
      fileChars: job.fileDelivery ? job.fileDelivery.file.text.length : 0
    };
  }

  enqueue(question, prompt, included, opts = {}) {
    const job = {
      id: String(this.nextId++), question, prompt, included: included || [], status: 'queued', answer: '', updatedAt: Date.now(),
      kind: opts.kind || 'chat', newChat: !!opts.newChat, expectConversation: opts.expectConversation || null,
      conversationUrl: opts.expectConversation || null, attempts: 0, dispatchedAt: 0, code: '',
      session: typeof opts.session === 'string' ? opts.session.slice(0, 16) : '', navigate: !!opts.navigate, navigations: 0,
      model: cleanModelText(opts.model || this.model.desired, 80),
      attachments: Array.isArray(opts.attachments) ? opts.attachments.slice(0, 3) : [],   // ảnh {name,mime,data(base64)} đã được attachments.cjs kiểm tra
      tool: normalizeTool(opts.tool),
      personal: typeof opts.personal === 'boolean' ? opts.personal : undefined,
      fileDelivery: normalizeFileDelivery(opts.fileDelivery),   // `prompt` vẫn là bản đầy đủ (gửi thẳng / chép thủ công)
      delivery: '',       // cách extension thực sự đã gửi: inline | file | inline_fallback
      files: [],         // tệp Gemini tạo ra: chỉ metadata { id, name, mime, size, kind }
      fileErrors: 0       // số tệp extension không tải/gửi được
    };
    this.jobs.push(job);
    while (this.jobs.length > 60) {
      const idx = this.jobs.findIndex(j => TERMINAL.has(j.status));
      this.jobs.splice(idx === -1 ? 0 : idx, 1);
    }
    this.emit('job', this.publicJob(job));
    this.wakeWaiters();
    return { id: job.id, question, included: job.included, status: job.status };
  }
  getJob(id) { return this.jobs.find(j => j.id === String(id)); }
  getPrompt(id) { const j = this.getJob(id); return j ? j.prompt : null; }

  setJob(job, patch) {
    // Job quay lại hàng đợi ⇒ lượt giao cũ hết hiệu lực: tab đã nhận nó trước đó (có thể đang bị Chrome đóng băng) không được báo kết quả nữa.
    if (patch.status === 'queued') patch = { ...patch, lease: '', claimed: false };
    Object.assign(job, patch, { updatedAt: Date.now() });
    if (TERMINAL.has(job.status) || job.status === 'queued') this.emit('job-ended:' + job.id);
    this.emit('job', this.publicJob(job));
    if (patch.status === 'queued') this.wakeWaiters();
  }
  checkUsage(language) {
    if (!this.isConnected()) return Promise.resolve({ error: 'offline' });
    if (this.usageRequest) return this.usageRequest.promise;
    const { promise, resolve } = Promise.withResolvers();
    const request = {
      id: crypto.randomUUID(), owner: this.primaryClientId(), language: language === 'en' ? 'en' : 'vi',
      dispatchedTo: '', promise,
      finish: result => {
        clearTimeout(timer);
        this.usageRequest = null;
        resolve(result);
      }
    };
    const timer = setTimeout(() => request.finish({ error: 'timeout' }), 22000);
    this.usageRequest = request;
    this.emit('usage-requested');
    this.wakeWaiters();
    return promise;
  }
  takeUsage(clientId) {
    const r = this.usageRequest;
    if (!r || !clientId || r.dispatchedTo || (r.owner && clientId !== r.owner)) return null;
    r.dispatchedTo = clientId;
    return { id: r.id, language: r.language };
  }
  watchJob(reqBody, res) {
    const job = this.getJob(reqBody.id);
    const state = () => !job || !job.lease || job.lease !== reqBody.lease || job.dispatchedTo !== reqBody.clientId
      ? 'stale' : job.status;
    if (!['dispatched', 'sent', 'streaming'].includes(state())) return this.json(res, 200, { state: state() });
    const usageAction = this.takeUsage(reqBody.clientId);
    if (usageAction) return this.json(res, 200, { state: state(), usageAction });
    const event = 'job-ended:' + job.id;
    const finish = () => {
      clearTimeout(timer);
      this.off(event, finish);
      this.off('closing', finish);
      this.off('usage-requested', finish);
      res.off('close', finish);
      if (!res.destroyed && !res.writableEnded) this.json(res, 200, { state: state(), usageAction: this.takeUsage(reqBody.clientId) || undefined });
    };
    const timer = setTimeout(finish, this.maxLongPollMs);
    this.once(event, finish);
    this.once('closing', finish);
    this.once('usage-requested', finish);
    res.once('close', finish);
  }
  cancel(id) {
    const job = this.getJob(id);
    if (!job || TERMINAL.has(job.status)) return false;
    this.setJob(job, { status: 'cancelled', answer: job.answer || '', code: 'cancelled' });
    return true;
  }
  /** Đưa job về hàng đợi với prompt mới (dùng khi tab Gemini lệch cuộc trò chuyện). */
  requeue(id, { prompt, newChat, expectConversation = null, attachments, fileDelivery = null }) {
    const job = this.getJob(id);
    if (!job) return false;
    this.setJob(job, { status: 'queued', prompt, newChat: !!newChat, expectConversation, conversationUrl: expectConversation, attempts: 0, code: '', answer: '', delivery: '', fileDelivery: normalizeFileDelivery(fileDelivery), ...(attachments !== undefined ? { attachments } : {}) });
    return true;
  }
  /** Dán câu trả lời thủ công (không cần extension). Đi qua cùng luồng sự kiện nên vòng lặp agent vẫn chạy tiếp. */
  completeManually(id, text) {
    const job = this.getJob(id);
    if (!job) throw new Error('Conversation not found');
    if (job.status === 'final') return false;
    const patch = resultPatch('final', String(text), '');
    this.setJob(job, patch);
    if (patch.status === 'error') throw new Error(patch.answer);
    return true;
  }
  /** Mở bộ chọn nguồn tải lên trong tab Gemini (người dùng tự chọn tệp ở đó; tệp đi kèm câu hỏi kế tiếp). */
  async repairSelectors(mode, rules) {
    if (!['inspect', 'test', 'apply', 'undo'].includes(mode)) throw Error('Thao tác không hợp lệ.');
    if (!this.isConnected()) throw Error('Extension chưa kết nối với tab Gemini Web.');
    if (this.extensionStatus().protocol < 6) throw Error('Hãy cập nhật extension rồi tải lại tab Gemini.');
    if (this.uiAction) throw Error('Tab đang xử lý yêu cầu khác. Hãy thử lại.');
    if (JSON.stringify(rules ?? {}).length > 2048) throw Error('Bộ quy tắc quá lớn.');
    return new Promise((resolve, reject) => {
      this.uiAction = { id: 'sr_' + crypto.randomUUID(), type: 'selectors', target: { mode, rules }, dispatched: false, at: Date.now(),
        finish: (ok, details, error) => ok && details ? resolve(details) : reject(Error(error || 'Tab chưa phản hồi. Hãy thử lại.')) };
      this.wakeWaiters();
    });
  }
  requestUiAction(type, target) {
    if (type !== 'upload' || !UPLOAD_TARGETS.includes(target)) return { ok: false, error: 'Nguồn tải lên không hợp lệ.' };
    if (!this.isConnected()) return { ok: false, error: 'Extension chưa kết nối với tab Gemini Web.' };
    if (this.uiAction) return { ok: false, error: 'Tab đang xử lý yêu cầu khác. Hãy thử lại.' };
    this.uiAction = { id: `ua_${++this.nextUiSeq}`, type, target, dispatched: false, at: Date.now() };
    this.wakeWaiters();
    return { ok: true, id: this.uiAction.id };
  }

  suspend() { this.suspended = true; }
  resume(now = Date.now()) {
    if (!this.suspended) return;
    this.suspended = false;
    for (const job of this.jobs) {
      if (job.status === 'dispatched') job.dispatchedAt = now;
      if (job.status === 'sent' || job.status === 'streaming') job.updatedAt = now;
    }
    this.wakeWaiters();
  }
  /** Job kẹt → xếp hàng lại hoặc báo lỗi thay vì treo vĩnh viễn. */
  sweep(now = Date.now()) {
    if (this.suspended) return;
    if (this.uiAction && now - this.uiAction.at > this.uiActionTimeoutMs) {
      const { id, finish } = this.uiAction;
      this.uiAction = null;
      finish?.(false);
      if (!finish) this.emit('ui', { id, ok: false, error: 'Tab Gemini Web không phản hồi. Hãy mở hoặc tải lại tab gemini.google.com.' });
    }
    for (const job of this.jobs) {
      if (job.status === 'dispatched' && now - job.dispatchedAt > this.dispatchTimeoutMs) {
        if (job.claimed) {
          this.setJob(job, { status: 'error', code: 'send_uncertain', answer: 'Tab đã nhận lượt gửi nhưng chưa xác nhận kết quả. Hãy kiểm tra cuộc trò chuyện trước khi gửi lại.' });
          continue;
        }
        if (job.dispatchedTo) {
          if (job.session && this.sessionOwners.get(job.session) === job.dispatchedTo) this.sessionOwners.delete(job.session);
          const ck = convKey(job.expectConversation);
          if (ck && this.convOwners.get(ck) === job.dispatchedTo) this.convOwners.delete(ck);
          this.clients.delete(job.dispatchedTo);
          job.dispatchedTo = '';
        }
        if (job.attempts < this.maxAttempts) this.setJob(job, { status: 'queued' });
        else this.setJob(job, { status: 'error', code: 'timeout', answer: 'Extension nhận việc nhưng không phản hồi. Kiểm tra tab Gemini rồi thử lại.' });
      } else if (job.status === 'sent' && now - job.updatedAt > this.waitTimeoutMs) {
        this.setJob(job, { status: 'error', code: 'timeout', answer: 'Gemini không trả lời trong thời gian cho phép.' });
      } else if (job.status === 'streaming' && now - job.updatedAt > this.streamIdleTimeoutMs) {
        // Giữ lại phần đã stream được để không mất công.
        this.setJob(job, { status: 'error', code: 'timeout', answer: job.answer || 'Phản hồi của Gemini bị đứng giữa chừng.' });
      }
    }
    // Nếu tab chủ cũ vừa đóng và hết thời gian ghim, đánh thức tab khác đang chờ để tiếp quản job còn trong hàng đợi.
    if (this.uiAction?.type === 'selectors' && this.waiters.size) this.wakeWaiters();
    if (this.jobs.some(j => j.status === 'queued') && this.waiters.size > 0) this.wakeWaiters();
    if (this.model.pendingAction && now - this.model.pendingAction.at > this.modelActionTimeoutMs) {
      this.model.pendingAction = null;
      this.model.syncStatus = 'error';
      this.model.syncError = 'Tab Gemini Web không phản hồi lệnh đồng bộ model. Hãy mở hoặc tải lại tab gemini.google.com.';
      this.emit('model', this.modelState());
    }
  }

  json(res, status, value) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify(value));
  }
  async body(req, maxBytes = 350_000) {
    let parts = [], length = 0;
    for await (const chunk of req) {
      length += chunk.length;
      if (length > maxBytes) throw new Error('Payload too large');
      parts.push(chunk);
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  }
  /** Thân yêu cầu dạng byte thô, tối đa max byte (vượt → ném lỗi). */
  async rawBody(req, max) {
    const parts = [];
    let length = 0;
    for await (const chunk of req) {
      length += chunk.length;
      if (length > max) throw new Error('Payload too large');
      parts.push(chunk);
    }
    return Buffer.concat(parts);
  }
  /**
   * POST /v1/pair (không cần token): chỉ nhận Origin chrome-extension://<id>. Trang web có Origin khác bị từ chối
   * ngay (không hiện hộp thoại) và cũng không đọc được phản hồi vì bridge không bật CORS.
   * Token chỉ được trả khi người dùng bấm "Cho phép" trong Amee, hoặc ID đã được cho phép trước đó.
   */
  async handlePair(req, res) {
    const m = /^chrome-extension:\/\/([a-p]{32})$/.exec(String(req.headers.origin || ''));
    if (!m) return this.json(res, 403, { error: 'Chỉ extension trình duyệt mới được xin ghép nối.' });
    const id = m[1];
    const grant = () => this.json(res, 200, { ok: true, url: `http://127.0.0.1:${this.port}`, token: this.token });
    if (this.trustedExtensions.has(id)) return grant();
    if (typeof this.onPairRequest !== 'function') return this.json(res, 503, { error: 'Amee chưa sẵn sàng ghép nối.' });
    if ((this.pairDenied.get(id) || 0) > Date.now()) return this.json(res, 429, { error: 'Yêu cầu ghép nối vừa bị từ chối. Thử lại sau ít phút.' });
    if (this.pairPending && this.pairPending.id !== id) return this.json(res, 409, { error: 'Đang có một yêu cầu ghép nối khác chờ bạn duyệt trong Amee.' });
    if (!this.pairPending) {
      const raw = String(req.headers['x-gps-extension-version'] || '');
      const decision = this.confirmPair(id, VERSION_RE.test(raw) ? raw : '').finally(() => { this.pairPending = null; });
      this.pairPending = { id, decision };
    }
    if (await this.pairPending.decision) return grant();
    return this.json(res, 403, { error: 'Bạn đã từ chối ghép nối trong Amee.' });
  }
  async confirmPair(id, version) {
    let allowed;
    try { allowed = await this.onPairRequest({ extensionId: id, version }); } catch { allowed = false; }
    if (allowed !== true) {
      this.pairDenied.set(id, Date.now() + this.pairCooldownMs);
      return false;
    }
    const list = cleanTrusted([...this.trustedExtensions, id]);
    this.trustedExtensions = new Set(list);
    this.emit('pair-trusted', list);
    return true;
  }

  async handle(req, res) {
    try {
      if (req.method === 'POST' && String(req.url || '').split('?')[0] === '/v1/pair') return await this.handlePair(req, res);
      const given = String(req.headers.authorization || '');
      const want = `Bearer ${this.token}`;
      const ok = given.length === want.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want));
      if (!ok) return this.json(res, 401, { error: 'Invalid bridge token' });
      const parsedUrl = new URL(req.url, 'http://127.0.0.1');
      const route = parsedUrl.pathname;
      // Extension tự khai phiên bản/giao thức; extension cũ không gửi header → protocol 0 → 'outdated'.
      if (route === '/v1/health' || route === '/v1/next' || req.headers['x-gps-extension-version']) this.noteExtension(req.headers);
      // Mọi yêu cầu của extension (kể cả /v1/result khi Gemini đang trả lời lâu và extension tạm ngừng long-poll) chứng tỏ tab còn sống.
      if (route !== '/v1/health' && req.headers['x-gps-extension-version']) this.lastSeen = Date.now();
      if (req.method === 'GET' && route === '/v1/health') {
        return this.json(res, 200, { ok: true, app: 'Amee', version: VERSION, protocol: PROTOCOL, tabConnected: this.isConnected() });
      }
      if (req.method === 'GET' && route === '/v1/next') {
        const wasConnected = this.isConnected();
        this.lastSeen = Date.now();
        const clientId = this.noteClient(parsedUrl.searchParams.get('client'), req.headers);
        const primary = this.primaryClientId();
        const passiveModel = parsedUrl.searchParams.get('currentModel');
        if (passiveModel && !(primary && clientId && primary !== clientId)) {
          // Không có currentThinking = nút trên Gemini không hiện cấp độ (giao diện 2026-12-10): giữ cấp độ đã biết.
          this.notePassiveModel(passiveModel, parsedUrl.searchParams.has('currentThinking') ? parsedUrl.searchParams.get('currentThinking') : undefined);
        }
        // Tab Gemini vừa nối lại sau khi ngắt: nếu người dùng đã chọn trước model/cấp độ khi offline thì đồng bộ ngay.
        if (!wasConnected && !this.model.pendingAction && !(primary && clientId && primary !== clientId)) {
          if (this.model.desired && this.model.current && !sameText(this.model.desired, this.model.current)) {
            this.queueModelAction('switch', this.model.desired);
            this.emit('model', this.modelState());
          } else if (this.maybeQueueThinking()) {
            this.emit('model', this.modelState());
          }
        }
        this.sweep();
        this.emit('heartbeat');
        const ready = this.takeNext(clientId);
        if (ready) return this.json(res, 200, ready);
        // Extension mới gửi ?wait=ms (long-poll); extension cũ không gửi → trả ngay như trước.
        const wait = Math.min(Math.max(parseInt(parsedUrl.searchParams.get('wait') || '0', 10) || 0, 0), this.maxLongPollMs);
        if (!wait) return this.json(res, 200, { job: null });
        const next = await this.waitForNext(wait, res, clientId);
        this.lastSeen = Date.now();
        if (clientId) this.noteClient(clientId, req.headers);
        if (res.writableEnded || res.destroyed) {
          // Client đã ngắt nhưng job lỡ được giao cho waiter này: trả job về hàng đợi để không mất.
          if (next.job) { const j = this.getJob(next.job.id); if (j && j.status === 'dispatched') { j.attempts = Math.max(0, j.attempts - 1); j.dispatchedTo = ''; this.setJob(j, { status: 'queued' }); } }
          else if (next.modelAction && this.model.pendingAction && this.model.pendingAction.id === next.modelAction.id) { this.model.pendingAction.dispatched = false; }
          else if (next.uiAction && this.uiAction && this.uiAction.id === next.uiAction.id) { this.uiAction.dispatched = false; }
          else if (next.usageAction && this.usageRequest?.id === next.usageAction.id) { this.usageRequest.dispatchedTo = ''; this.wakeWaiters(); }
          return;
        }
        return this.json(res, 200, next);
      }
      if (req.method === 'POST' && route === '/v1/usage') {
        const body = await this.body(req, 4096);
        const r = this.usageRequest;
        if (!r || body.id !== r.id || !r.dispatchedTo || body.clientId !== r.dispatchedTo) return this.json(res, 409, { error: 'Stale usage check' });
        const row = value => {
          const used = value?.used;
          return { used: Number.isFinite(used) && used >= 0 && used <= 100 ? used : null, reset: cleanLine(value?.reset, 120) };
        };
        const session = row(body.session), week = row(body.week);
        r.finish([session, week].some(w => w.used !== null || w.reset)
          ? { session, week, checkedAt: Date.now(), zone: cleanLine(body.zone, 64) }
          : { error: 'unavailable' });
        return this.json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && route === '/v1/job-watch') {
        return this.watchJob(await this.body(req), res);
      }
      if (req.method === 'POST' && route === '/v1/recover') {
        const body = await this.body(req);
        const id = this.noteClient(body?.clientId, req.headers);
        const job = id && this.jobs.find(j => j.dispatchedTo === id && j.claimed && !TERMINAL.has(j.status));
        const recovery = job ? { id: job.id, lease: job.lease, tool: job.tool || '', url: job.conversationUrl || job.expectConversation || '',
          queries: job.priorQueries, hasFiles: !!job.files?.length, digest: crypto.createHash('sha256').update(job.prompt.replace(/\s+/g, ' ').trim()).digest('hex') } : null;
        return this.json(res, 200, { ok: true, recovery });
      }
      if (req.method === 'GET' && route === '/v1/model') {
        return this.json(res, 200, { ok: true, model: this.modelState() });
      }
      if (req.method === 'POST' && route === '/v1/model') {
        this.lastSeen = Date.now();
        const body = await this.body(req);
        const st = this.applyModelReport(body || {});
        return this.json(res, 200, { ok: true, model: st });
      }
      if (req.method === 'POST' && route === '/v1/model/passive') {
        // Model hiển thị trên Gemini Web (người dùng tự đổi) trong lúc long-poll đang chờ.
        this.lastSeen = Date.now();
        const body = await this.body(req);
        const clientId = this.noteClient(body && body.clientId, req.headers);
        const primary = this.primaryClientId();
        if (!(primary && clientId && primary !== clientId)) {
          this.notePassiveModel(body && body.current, body && typeof body.thinking === 'string' ? body.thinking : undefined);
        }
        return this.json(res, 200, { ok: true, model: this.modelState() });
      }
      if (req.method === 'POST' && route === '/v1/result') {
        // A JSON-escaped UTF-16 code unit can occupy six bytes on the wire.
        const body = await this.body(req, MAX_RESULT_LENGTH * 6 + 200_000);
        const reportClientId = this.noteClient(body && body.clientId, req.headers);
        const job = this.getJob(body.id);
        if (!job) return this.json(res, 404, { error: 'Job not found' });
        if (!['claim', 'sent', 'streaming', 'final', 'error'].includes(body.status)) return this.json(res, 400, { error: 'Bad status' });
        if (typeof body.text !== 'string') return this.json(res, 400, { error: 'Text must be a string' });
        // Kết quả từ một lượt giao cũ (job đã được giao lại cho tab khác): bỏ qua và bảo tab đó dừng. Extension cũ không gửi mã thuê → vẫn nhận.
        if (typeof body.lease === 'string' && body.lease !== (job.lease || '')) return this.json(res, 200, { ok: true, stale: true });
        // "claim": tab hỏi lại ngay trước khi điền prompt xem mình còn giữ job không (không đổi trạng thái job).
        if (body.status === 'claim') {
          if (job.status === 'cancelled') return this.json(res, 200, { ok: true, cancelled: true });
          if (job.status !== 'dispatched') return this.json(res, 200, { ok: true, stale: true });
          job.dispatchedAt = Date.now();
          job.claimed = true;
          job.priorQueries = Number.isSafeInteger(body.queries) ? body.queries : null;
          if (convKey(body.conversationUrl)) job.conversationUrl = body.conversationUrl.slice(0, 300);
          this.bindJobClient(job, reportClientId, body.conversationUrl);
          return this.json(res, 200, { ok: true });
        }
        // Extension phải chuyển sang đúng cuộc trò chuyện của phiên này (nhiều phiên song song): xếp hàng lại, tối đa 3 lần.
        if (body.status === 'error' && body.code === 'navigating' && job.status === 'dispatched' && !job.claimed && job.navigations < 3) {
          this.setJob(job, { status: 'queued', navigations: job.navigations + 1, attempts: 0, code: '' });
          return this.json(res, 200, { ok: true, requeued: true });
        }
        // Job đã huỷ: báo cho extension dừng chờ.
        if (job.status === 'cancelled') return this.json(res, 200, { ok: true, cancelled: true });
        // Cập nhật muộn/trùng không được ghi đè câu trả lời đã hoàn tất.
        if (job.status === 'final') return this.json(res, 200, { ok: true, duplicate: true });
        // Job đã chốt lỗi (ví dụ watchdog hết giờ): không để tín hiệu muộn làm sống lại job cũ và bảo tab nhả job ngay.
        if (job.status === 'error') return this.json(res, 200, { ok: true, stale: true });
        // Tab có mã thuê luôn "claim" trước khi điền prompt, nên chữ/trạng thái gửi tới TRƯỚC claim chắc chắn là câu trả lời
        // cũ còn trên trang (ví dụ lúc đang mở chat mới): bỏ qua, không để nó biến job thành "streaming" rồi treo.
        if (typeof body.lease === 'string' && body.lease && !job.claimed && ['sent', 'streaming', 'final'].includes(body.status)) return this.json(res, 200, { ok: true, early: true });
        const patch = resultPatch(body.status, body.text, typeof body.code === 'string' ? body.code.slice(0, 40) : '');
        if (body.status === 'final') {
          // Older extension workers clipped at exactly 180000 without sending the original length.
          const legacyBoundary = body.originalLength === undefined && body.text.length === 180_000 && req.headers['x-gps-extension-version'];
          if (legacyBoundary || (body.originalLength !== undefined && body.originalLength !== body.text.length)) {
            Object.assign(patch, { status: 'error', code: 'response_too_long', answer: 'Amee chưa nhận đủ phản hồi. Hãy gửi lại thành nhiều lượt ngắn.' });
          }
        }
        if (Number.isInteger(body.fileErrors) && body.fileErrors > 0) patch.fileErrors = Math.min(body.fileErrors, this.maxFilesPerJob);
        const thoughts = cleanThoughts(body.thoughts);
        if (thoughts && thoughts.length) patch.thoughts = thoughts;
        if (Number.isFinite(body.thinkingMs) && body.thinkingMs > 0) patch.thinkingMs = Math.min(Math.round(body.thinkingMs), 3_600_000);
        if (body.status === 'final') { const sug = cleanSuggestions(body.suggestions); if (sug) patch.suggestions = sug; }
        const delivered = normalizeDelivered(body.delivery);
        if (delivered) patch.delivery = delivered;
        if (typeof body.conversationUrl === 'string' && /^https:\/\/gemini\.google\.com\//.test(body.conversationUrl)) patch.conversationUrl = body.conversationUrl.slice(0, 300);
        if (['sent', 'streaming', 'final'].includes(body.status)) this.bindJobClient(job, reportClientId, patch.conversationUrl);
        this.setJob(job, patch);
        return this.json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && route === '/v1/file') {
        // Tệp Gemini tạo ra, gửi TRƯỚC kết quả cuối của job. Byte thô (không JSON); kiểm tra loại + lưu do main (onReceiveFile).
        const job = this.getJob(parsedUrl.searchParams.get('job'));
        if (!job) return this.json(res, 404, { error: 'Job not found' });
        if (job.status === 'cancelled' || (TERMINAL.has(job.status) && Date.now() - job.updatedAt > 5 * 60_000)) return this.json(res, 409, { error: 'Job đã kết thúc.' });
        const fileLease = parsedUrl.searchParams.get('lease');
        if (fileLease !== null && fileLease !== (job.lease || '')) return this.json(res, 409, { error: 'Job đã được giao cho tab Gemini khác.' });
        if (typeof this.onReceiveFile !== 'function') return this.json(res, 503, { error: 'Amee chưa sẵn sàng nhận tệp.' });
        if ((job.files || []).length >= this.maxFilesPerJob) return this.json(res, 429, { error: 'Quá nhiều tệp cho một câu trả lời.' });
        const declared = parseInt(String(req.headers['content-length'] || '0'), 10) || 0;
        if (declared > this.maxFileBytes) return this.json(res, 413, { error: 'Tệp quá lớn.' });
        let data;
        try { data = await this.rawBody(req, this.maxFileBytes); }
        catch { return this.json(res, 413, { error: 'Tệp quá lớn.' }); }
        const kind = ['image', 'video', 'audio', 'file'].includes(parsedUrl.searchParams.get('kind')) ? parsedUrl.searchParams.get('kind') : 'file';
        let meta;
        try { meta = await this.onReceiveFile({ jobId: job.id, name: String(parsedUrl.searchParams.get('name') || '').slice(0, 120), kind, data }); }
        catch (err) { return this.json(res, err && err.status ? err.status : 400, { error: String((err && err.message) || err) }); }
        const clean = { id: String(meta.id), name: String(meta.name), mime: String(meta.mime), size: Number(meta.size) || 0, kind: String(meta.kind) };
        this.setJob(job, { files: [...(job.files || []), clean] });
        return this.json(res, 200, { ok: true, file: clean });
      }
      if (req.method === 'POST' && route === '/v1/ui') {
        const body = await this.body(req);
        const id = cleanModelText(body && body.actionId, 40);
        if (!this.uiAction || this.uiAction.id !== id || !this.uiAction.dispatched) return this.json(res, 409, { error: 'Expired UI action' });
        const { finish } = this.uiAction;
        this.uiAction = null;
        if (finish) {
          finish(body.ok === true, body.details, cleanModelText(body.error, 200));
          return this.json(res, 200, { ok: true });
        }
        this.emit('ui', { id, ok: !!(body && body.ok === true), error: cleanModelText(body && body.error, 200) });
        return this.json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && route === '/v1/write-file') {
        // Trình duyệt chỉ được ĐỀ XUẤT; việc ghi thật phải được duyệt trong Amee.
        const body = await this.body(req);
        if (!body.path || typeof body.content !== 'string') return this.json(res, 400, { error: 'path and content are required' });
        if (!this.onProposeWrite) return this.json(res, 503, { error: 'No workspace active in Amee' });
        try {
          const result = await this.onProposeWrite(String(body.path), body.content);
          return this.json(res, 200, { ok: true, pending: true, result });
        } catch (err) {
          return this.json(res, 400, { error: err.message || String(err) });
        }
      }
      if (req.method === 'GET' && route === '/v1/workspace') {
        this.lastSeen = Date.now();
        const ws = this.onGetWorkspace ? await this.onGetWorkspace() : null;
        return this.json(res, 200, { ok: true, workspace: ws });
      }
      return this.json(res, 404, { error: 'Unknown endpoint' });
    } catch (error) {
      return this.json(res, 400, { error: String(error.message || error) });
    }
  }
}
module.exports = { Bridge, loadOrCreateState, saveState, VERSION, PROTOCOL, DEFAULT_PORT, TOOL_IDS, UPLOAD_TARGETS, normalizeTool, cleanThoughts, cleanSuggestions };

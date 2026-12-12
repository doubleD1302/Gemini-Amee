'use strict';
/**
 * Lịch sử hạn mức + số token của từng profile CLI, cho biểu đồ trong dashboard Profile.
 * Nguồn:
 *   - mỗi lần CliWatcher đọc được hạn mức (mọi CLI) ⇒ một điểm, lưu ở userData/cli-usage.json (8 ngày);
 *   - Codex: các sự kiện `token_count` trong nhật ký phiên của profile (CODEX_HOME/sessions) ⇒ có số liệu cả trước khi cài bản này.
 *     CHỈ lấy thời gian, phần trăm hạn mức và số token của các dòng đó; không đọc/giữ nội dung hội thoại;
 *   - agy/OpenCode: số token CLI báo khi một lượt chạy trong Amee kết thúc.
 * Không chứa email, đường dẫn, prompt.
 */
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const KEEP_MS = 8 * 86400_000;
const MAX_POINTS = 700;          // mỗi cửa sổ hạn mức
const MAX_SERIES = 10;           // mỗi profile
const MAX_PROFILES = 40;
const SAVE_DELAY_MS = 20_000;
const LOG_DIR_DAYS = 30;         // phiên mở từ lâu vẫn có thể được chạy tiếp hôm nay
const MAX_LOG_BYTES = 96 * 1024 * 1024;
const MAX_LOG_FILES = 400;
const MAX_LINE = 64 * 1024;

const ID_RE = /^(codex|agy|opencode):[^\s]{1,64}$/;
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n);
const seriesKey = w => `${clean(w.group, 40)}|${clean(w.label, 30)}`;
const round1 = n => Math.round(n * 10) / 10;

/** Ngày theo giờ máy, dạng YYYY-MM-DD. */
function dayKey(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Thêm điểm [t, còn lại %, giờ hồi]; giá trị không đổi ⇒ kéo dài điểm cuối (giữ 2 đầu của đoạn phẳng). left = null: ngắt đường. */
function pushPoint(points, t, left, resetsAt) {
  const n = points.length, last = points[n - 1];
  if (last && t < last[0]) return;
  if (last && last[1] === left) {
    if (left === null) return;
    if (n > 1 && points[n - 2][1] === left) { last[0] = t; last[2] = resetsAt; return; }
  }
  points.push([t, left, resetsAt]);
}
/** Giảm số điểm mà vẫn giữ các chỗ ngắt và hai đầu. */
function thin(points, max) {
  if (points.length <= max) return points;
  const step = points.length / max, out = [];
  let next = 0;
  points.forEach((p, i) => { if (i >= next || p[1] === null || i === points.length - 1) { out.push(p); if (i >= next) next += step; } });
  return out;
}

/** Một dòng nhật ký Codex → {t, windows, total, last, plan}, hoặc null khi không phải `token_count`. */
function parseTokenLine(line, parseWindows) {
  if (line.length > MAX_LINE || !line.includes('"token_count"')) return null;
  let o; try { o = JSON.parse(line); } catch { return null; }
  const p = o && o.payload;
  if (!p || p.type !== 'token_count') return null;
  const t = Date.parse(o.timestamp);
  if (!Number.isFinite(t)) return null;
  // Phần đọc lại từ bộ nhớ đệm chiếm gần hết input của mỗi bước, tính vào thì con số vô nghĩa.
  const fresh = u => (u && typeof u === 'object' ? Math.max(0, (Number(u.input_tokens) || 0) - (Number(u.cached_input_tokens) || 0)) + (Number(u.output_tokens) || 0) : null);
  return { t, windows: parseWindows(p.rate_limits), total: fresh(p.info && p.info.total_token_usage), last: fresh(p.info && p.info.last_token_usage) };
}

class UsageHistory {
  /** @param {{file:string, parseWindows:(rl:any)=>any[], now?:()=>number}} opts */
  constructor({ file, parseWindows, now = Date.now }) {
    Object.assign(this, { file, parseWindows, now });
    this.data = this._load();
    this._logs = new Map();      // tệp nhật ký → {sig, points, tokens}
    this._scans = new Map();     // profile → Promise đang quét
    this._timer = null;
  }
  _load() {
    const out = {};
    let raw; try { raw = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return out; }
    const min = this.now() - KEEP_MS, max = this.now() + 60_000;
    for (const [id, p] of Object.entries((raw && raw.profiles) || {}).slice(0, MAX_PROFILES)) {
      if (!ID_RE.test(id) || !p || typeof p !== 'object') continue;
      const series = {}, tokens = {};
      for (const [k, s] of Object.entries(p.series || {}).slice(0, MAX_SERIES)) {
        if (!s || !Array.isArray(s.points)) continue;
        const points = s.points.filter(x => Array.isArray(x) && Number.isFinite(x[0]) && x[0] >= min && x[0] <= max && (x[1] === null || (Number.isFinite(x[1]) && x[1] >= 0 && x[1] <= 100)))
          .map(x => [x[0], x[1], Number.isFinite(x[2]) ? x[2] : null]).sort((a, b) => a[0] - b[0]).slice(-MAX_POINTS);
        series[clean(k, 80)] = { label: clean(s.label, 30), group: clean(s.group, 40), points };
      }
      for (const [d, n] of Object.entries(p.tokens || {}).slice(-10)) if (/^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(n) && n > 0) tokens[d] = Math.round(n);
      out[id] = { series, tokens };
    }
    return out;
  }
  _profile(id) { return (this.data[id] ||= { series: {}, tokens: {} }); }
  _saveSoon() {
    if (this._timer) return;
    this._timer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
    if (this._timer.unref) this._timer.unref();
  }
  flush() {
    if (!this._timer) return;
    clearTimeout(this._timer); this._timer = null;
    const tmp = `${this.file}.${process.pid}.tmp`;
    try { fs.writeFileSync(tmp, JSON.stringify({ version: 1, profiles: this.data })); fs.renameSync(tmp, this.file); }
    catch { try { fs.rmSync(tmp, { force: true }); } catch { /* bỏ qua */ } }
  }

  /** Ghi một lần đọc hạn mức thành công. Số liệu cũ (lỗi, hoặc lấy từ nhật ký khi mất mạng) bị bỏ qua. */
  record(id, entry) {
    const q = entry && !entry.error && entry.quota;
    if (!ID_RE.test(id) || !q || !Array.isArray(q.windows) || !q.windows.length || !q.at) return;
    const now = this.now(), p = this._profile(id);
    if (now - q.at > 5 * 60_000) return;
    for (const w of q.windows.slice(0, MAX_SERIES)) {
      const k = seriesKey(w);
      if (!p.series[k] && Object.keys(p.series).length >= MAX_SERIES) continue;
      const s = (p.series[k] ||= { label: clean(w.label, 30), group: clean(w.group, 40), points: [] });
      const left = w.resetsAt && w.resetsAt <= now ? 100 : round1(Math.max(0, Math.min(100, 100 - w.usedPercent)));
      pushPoint(s.points, q.at, left, w.resetsAt || null);
      while (s.points.length && s.points[0][0] < now - KEEP_MS) s.points.shift();
      if (s.points.length > MAX_POINTS) s.points = thin(s.points, Math.round(MAX_POINTS * 0.75));
    }
    this._saveSoon();
  }
  /** Mở cửa sổ đăng nhập: có thể đổi tài khoản ⇒ ngắt đường, dự báo không tính qua chỗ này. */
  breakLine(id) {
    const p = this.data[id];
    if (!p) return;
    for (const s of Object.values(p.series)) pushPoint(s.points, this.now(), null, null);
    this._saveSoon();
  }
  /** Token của một lượt chạy trong Amee (agy/OpenCode; Codex đã có trong nhật ký phiên nên không cộng để khỏi tính hai lần). */
  addTokens(id, usage) {
    if (!ID_RE.test(id) || id.startsWith('codex:') || !usage || typeof usage !== 'object') return;
    const input = Number(usage.input_tokens) || 0, cached = Number(usage.cached_input_tokens) || 0;
    // OpenCode báo input đã trừ phần đọc lại từ bộ nhớ đệm, agy thì chưa.
    const fresh = id.startsWith('opencode:') ? input : Math.max(0, input - cached);
    const n = Math.round(fresh + (Number(usage.output_tokens) || 0));
    if (!(n > 0)) return;
    const p = this._profile(id), d = dayKey(this.now());
    p.tokens[d] = (p.tokens[d] || 0) + n;
    const keep = Object.keys(p.tokens).sort().slice(-8);
    p.tokens = Object.fromEntries(keep.map(k => [k, p.tokens[k]]));
    this._saveSoon();
  }
  remove(id) { if (this.data[id]) { delete this.data[id]; this._saveSoon(); } }

  /** Các nhật ký phiên Codex còn được ghi trong 8 ngày qua, mới nhất trước. */
  _logFiles(home) {
    const root = path.join(home, 'sessions'), now = this.now(), out = [];
    for (let i = 0; i < LOG_DIR_DAYS; i++) {
      const [y, m, d] = dayKey(now - i * 86400_000).split('-');
      const dir = path.join(root, y, m, d);
      let names; try { names = fs.readdirSync(dir); } catch { continue; }
      for (const f of names) {
        if (!/^rollout-.*\.jsonl$/.test(f)) continue;
        const file = path.join(dir, f);
        let st; try { st = fs.lstatSync(file); } catch { continue; }
        if (st.isFile() && st.mtimeMs >= now - KEEP_MS && st.size <= MAX_LOG_BYTES) out.push({ file, sig: `${st.size}:${st.mtimeMs}`, at: st.mtimeMs });
      }
    }
    return out.sort((a, b) => b.at - a.at).slice(0, MAX_LOG_FILES);
  }
  async _readLog(file) {
    const points = [], tokens = [];
    let prev = null;
    const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
    for await (const line of rl) {
      const e = parseTokenLine(line, this.parseWindows);
      if (!e) continue;
      if (e.windows.length) points.push({ t: e.t, windows: e.windows });
      if (e.total === null) continue;
      // Codex phát lại sự kiện khi chỉ hạn mức đổi ⇒ lấy phần tăng của tổng, không cộng `last` mỗi lần.
      const delta = prev === null || e.total < prev ? Math.min(e.total, e.last ?? e.total) : e.total - prev;
      prev = e.total;
      if (delta > 0) tokens.push([e.t, delta]);
    }
    return { points, tokens };
  }
  /** Quét nhật ký Codex của profile; chỉ đọc lại tệp đã đổi. */
  scan(id, home) {
    if (this._scans.has(id)) return this._scans.get(id);
    const job = (async () => {
      const files = this._logFiles(home), logs = [];
      for (const f of files) {
        let c = this._logs.get(f.file);
        if (!c || c.sig !== f.sig) {
          try { c = { sig: f.sig, ...await this._readLog(f.file) }; } catch { continue; }
          this._logs.set(f.file, c);
        }
        logs.push(c);
      }
      const alive = new Set(files.map(f => f.file)), prefix = path.join(home, 'sessions') + path.sep;
      for (const k of this._logs.keys()) if (k.startsWith(prefix) && !alive.has(k)) this._logs.delete(k);
      return logs;
    })().finally(() => this._scans.delete(id));
    this._scans.set(id, job);
    return job;
  }

  /** Số liệu vẽ biểu đồ của một profile. */
  async snapshot({ id, kind, home }) {
    const now = this.now(), min = now - KEEP_MS, own = this.data[id] || { series: {}, tokens: {} };
    const series = new Map(Object.entries(own.series).map(([k, s]) => [k, { label: s.label, group: s.group, raw: s.points.slice() }]));
    const tokens = { ...own.tokens };
    if (kind === 'codex') {
      const logs = await this.scan(id, home).catch(() => []);
      for (const log of logs) {
        for (const e of log.points) for (const w of e.windows) {
          if (e.t < min || e.t > now) continue;
          const k = seriesKey(w);
          if (!series.has(k)) series.set(k, { label: clean(w.label, 30), group: '', raw: [] });
          series.get(k).raw.push([e.t, round1(100 - w.usedPercent), w.resetsAt || null]);
        }
        for (const [t, n] of log.tokens) if (t >= min && t <= now) { const d = dayKey(t); tokens[d] = (tokens[d] || 0) + n; }
      }
    }
    const days = [];
    // Đi theo ngày lịch (không trừ 24 giờ) để không lặp/mất ngày khi đổi giờ mùa hè.
    for (let i = 6; i >= 0; i--) { const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - i); const key = dayKey(d.getTime()); days.push({ day: key, tokens: Math.round(tokens[key] || 0) }); }
    return {
      series: [...series.values()].map(s => {
        const points = [];
        for (const p of s.raw.sort((a, b) => a[0] - b[0])) pushPoint(points, p[0], p[1], p[2]);
        return { label: s.label, group: s.group, points: thin(points, MAX_POINTS) };
      }).filter(s => s.points.length),
      days
    };
  }
}

module.exports = { UsageHistory, parseTokenLine, pushPoint, thin, dayKey, KEEP_MS, MAX_POINTS };

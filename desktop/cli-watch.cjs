'use strict';
/**
 * Tự cập nhật hạn mức và trạng thái đăng nhập của các profile CLI, đẩy ra giao diện (không cần bấm "Xem hạn mức").
 * Nhịp đọc (mỗi lần là một tiến trình CLI ngắn, không chạy lượt nào nên không tốn hạn mức):
 *   - profile đang chạy trong một phiên: 30 giây, và ngay khi lượt chạy kết thúc
 *   - profile đã đăng nhập còn lại: Codex/agy 2 phút, OpenCode 10 phút (phải bật server tạm nên nặng hơn)
 *   - cửa sổ thu nhỏ/ẩn và không có điện thoại đang xem: chỉ profile đang chạy
 * Lỗi ⇒ giữ số liệu cũ, giãn dần tới 15 phút. Tối đa 2 tiến trình đọc hạn mức cùng lúc.
 */
const BUSY_MS = 30_000;
const IDLE_MS = Object.freeze({ codex: 120_000, agy: 120_000, opencode: 600_000 });
const MAX_BACKOFF_MS = 15 * 60_000;
const AUTH_MS = 5 * 60_000;
const LOGIN_POLL_MS = 5000;
const LOGIN_WATCH_MS = 10 * 60_000;
const TICK_MS = 5000;
const MAX_PARALLEL = 2;

class CliWatcher {
  /**
   * @param {{service:any, isVisible?:()=>boolean, onQuota?:(id:string, entry:any)=>void, onProfiles?:(list:any[])=>void, busy?:()=>Iterable<string>, now?:()=>number}} opts
   */
  constructor({ service, isVisible = () => true, onQuota = () => {}, onProfiles = () => {}, busy = () => [], now = Date.now }) {
    Object.assign(this, { service, isVisible, onQuota, onProfiles, busy, now });
    this.entries = new Map();    // id → {quota, error, checkedAt}
    this._next = new Map();      // id → thời điểm đọc kế tiếp
    this._fails = new Map();
    this._running = new Set();
    this._again = new Set();     // được yêu cầu đọc lại trong lúc đang đọc (số liệu đang đọc có thể đã cũ)
    this._logins = new Map();    // id → hạn theo dõi sau khi mở cửa sổ đăng nhập
    this._authAt = -Infinity;
    this._authBusy = false;
    this._last = '';
    this._timer = null;
    service.onLogin = id => this.loginStarted(id);
  }
  /** Bắt đầu khi giao diện hỏi lần đầu; gọi lại không tạo thêm bộ đếm. */
  start() {
    if (this._timer) return;
    this._timer = setInterval(() => this.tick(), TICK_MS);
    if (this._timer.unref) this._timer.unref();
    this.tick();
  }
  stop() { clearInterval(this._timer); this._timer = null; }
  snapshot() { return Object.fromEntries(this.entries); }

  _busyIds() {
    const ids = new Set(this.busy());   // Studio chạy phiên CLI riêng, không nằm trong service
    for (const s of this.service.allSessions?.() ?? this.service.sessions.values()) if (s.isRunning() && s.state.profileId) ids.add(s.state.profileId);
    return ids;
  }
  tick() {
    const now = this.now(), visible = this.isVisible(), busy = this._busyIds();
    if (visible) this._checkAuth(now);
    const list = this.service.profiles.list();
    const alive = new Set(list.map(p => p.id));
    for (const id of [...this.entries.keys()]) if (!alive.has(id)) this._forget(id);
    this._publishProfiles(list);
    const due = list
      .filter(p => p.loggedIn && !this._running.has(p.id) && (visible || busy.has(p.id)))
      .filter(p => {
        const at = this._next.get(p.id) ?? 0;
        // Vừa bắt đầu chạy: không chờ hết nhịp 2 phút của lúc rảnh.
        const entry = this.entries.get(p.id);
        return at <= now || (busy.has(p.id) && !this._fails.get(p.id) && !!entry && now - entry.checkedAt >= BUSY_MS);
      })
      .sort((a, b) => Number(busy.has(b.id)) - Number(busy.has(a.id)) || (this._next.get(a.id) ?? 0) - (this._next.get(b.id) ?? 0));
    for (const p of due) {
      if (this._running.size >= MAX_PARALLEL) break;
      void this.refresh(p.id);
    }
  }
  /** Đọc ngay một profile (hết lượt chạy, vừa đăng nhập, người dùng bấm làm mới). */
  async refresh(id) {
    if (this._running.has(id)) { this._again.add(id); return; }
    let kind;
    try { kind = this.service.profiles.get(id).kind; } catch { return; }
    this._running.add(id);
    const prev = this.entries.get(id);
    let entry;
    try {
      entry = { quota: await this.service.quota(id, { refresh: true }), error: '', checkedAt: this.now() };
      this._fails.delete(id);
    } catch (err) {
      this._fails.set(id, (this._fails.get(id) || 0) + 1);
      entry = { quota: prev ? prev.quota : null, error: String((err && err.message) || err).slice(0, 300), checkedAt: this.now() };
    } finally { this._running.delete(id); }
    // Profile bị gỡ trong lúc đang đọc ⇒ bỏ kết quả.
    try { this.service.profiles.get(id); } catch { this._forget(id); return; }
    const base = this._busyIds().has(id) ? BUSY_MS : (IDLE_MS[kind] || IDLE_MS.codex);
    this._next.set(id, this._again.delete(id) ? 0 : this.now() + Math.min(MAX_BACKOFF_MS, base * 2 ** (this._fails.get(id) || 0)));
    this.entries.set(id, entry);
    this.onQuota(id, entry);
    if (this._timer) this.tick();
  }
  /** Đọc lại tất cả càng sớm càng tốt (cửa sổ được mở lại, bấm nút làm mới). maxAgeMs: bỏ qua số liệu còn mới hơn mức này. */
  refreshAll(maxAgeMs = 0) {
    const now = this.now();
    for (const [id, e] of this.entries) if (now - e.checkedAt >= maxAgeMs) this._next.set(id, 0);
    this.tick();
  }
  /** Danh sách profile vừa thay đổi (thêm/gỡ) ⇒ kiểm tra đăng nhập ngay. */
  profilesChanged() { this._authAt = -Infinity; if (this._timer) this.tick(); }

  loginStarted(id) {
    this._forget(id);
    this.onQuota(id, null);      // bỏ số liệu của tài khoản cũ
    this._logins.set(id, { until: this.now() + LOGIN_WATCH_MS, next: this.now() + LOGIN_POLL_MS });
  }
  _forget(id) { this.entries.delete(id); this._next.delete(id); this._fails.delete(id); this._again.delete(id); }

  _checkAuth(now) {
    for (const [id, w] of this._logins) {
      if (now > w.until) { this._logins.delete(id); continue; }
      if (now < w.next) continue;
      w.next = now + LOGIN_POLL_MS;
      void this.service.refreshAuth(id, { force: true }).then(() => {
        const p = this.service.profiles.list().find(x => x.id === id);
        if (!p) { this._logins.delete(id); return; }
        // Codex đổi tài khoản: auth.json vốn đã có nên không biết lúc nào xong ⇒ cứ đọc lại hạn mức trong thời gian theo dõi.
        if (p.loggedIn && p.kind !== 'codex') this._logins.delete(id);
        if (!p.loggedIn) return;
        if (p.kind === 'codex') w.next = this.now() + BUSY_MS;
        this.service.forgetModels(id);
        this._next.set(id, 0);
        this.tick();
      }).catch(() => {});
    }
    if (this._authBusy || now - this._authAt < AUTH_MS) return;
    this._authAt = now;
    this._authBusy = true;
    Promise.resolve(this.service.refreshAuth(null, {})).catch(() => {}).finally(() => { this._authBusy = false; if (this._timer) this.tick(); });
  }
  _publishProfiles(list) {
    const sig = JSON.stringify(list.map(p => [p.id, p.loggedIn, p.accounts || null]));
    if (sig === this._last) return;
    this._last = sig;
    this.onProfiles(list);
  }
}

module.exports = { CliWatcher, BUSY_MS, IDLE_MS, LOGIN_POLL_MS };

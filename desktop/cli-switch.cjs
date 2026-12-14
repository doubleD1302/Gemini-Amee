'use strict';
/**
 * Tự chuyển việc sang profile khác CÙNG LOẠI (Codex → Codex, agy → agy, OpenCode → OpenCode) khi tài khoản đang chạy hết hạn mức.
 * Nhận biết hết hạn mức bằng hai nguồn: lỗi CLI báo khi đang chạy, và số hạn mức Amee đọc định kỳ (cli-watch.cjs).
 * Hàm thuần + sổ ghi trong bộ nhớ; không chạy tiến trình, không đọc đăng nhập.
 */
/** Còn dưới mức này (%) coi như đã hết; profile nhận việc phải còn ít nhất USABLE. */
const EMPTY = 1;
const USABLE = 3;
/** CLI báo hết hạn mức nhưng số liệu không cho biết giờ hồi: tránh profile đó chừng này rồi thử lại. */
const COOLDOWN_MS = 15 * 60_000;

const QUOTA_ERR_RES = [
  /(usage|rate)[_ -]limits?([_ -](ed|reached|exceeded))?(?![a-z])/i, /rate[_ -]limited/i,
  /quota[_ -](exceeded|exhausted|reached)/i, /exceeded your (current )?quota/i, /insufficient[_ ]quota/i, /exhausted[^\n]{0,60}(quota|capacity)/i, /quota[^\n]{0,60}(exhausted|exceeded|reached)/i,
  /resource[_ ]exhausted/i, /too many requests/i, /\b429\b/, /out of credits/i, /try again in \d+/i, /hết hạn mức/i,
  /(hit|reached|exceeded) (your|the) [^\n]{0,30}limit/i, /\blimit (has been )?reached/i
];
// Đầy ngữ cảnh / quá dài không phải hết hạn mức: đổi tài khoản cũng không giúp gì.
const CONTEXT_RE = /context[_ -]?(window|length|limit)|maximum context|(token|output|input|prompt|turn)s?[_ -](length |size )?limit|too long/i;
function isQuotaError(text) {
  const s = String(text || '');
  return QUOTA_ERR_RES.some(r => r.test(s)) && !(CONTEXT_RE.test(s) && !/(usage|rate)[_ -]limit|quota|\b429\b/i.test(s));
}

const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
function windowLeft(w, now) {
  if (w.resetsAt && w.resetsAt <= now) return 100;
  return Math.max(0, Math.min(100, 100 - w.usedPercent));
}
/**
 * Các cửa sổ hạn mức áp dụng cho model đang dùng.
 * Codex: nhóm '' dùng chung + nhóm riêng trùng tên model. agy: nhóm Gemini và nhóm Claude/GPT tách biệt; không rõ model ⇒ null (mọi nhóm).
 */
function windowsFor(quota, model) {
  const all = quota && Array.isArray(quota.windows) ? quota.windows : [];
  const m = norm(model), groups = [...new Set(all.map(w => w.group || ''))];
  if (groups.includes('')) return all.filter(w => !w.group || (m && m.includes(norm(w.group))));
  if (!m || groups.length < 2) return groups.length < 2 ? all : null;
  const family = /claude|gpt|opus|sonnet/.test(m) ? /claude|gpt/i : /gemini/.test(m) ? /gemini/i : null;
  const hit = family ? all.filter(w => family.test(w.group || '')) : [];
  return hit.length ? hit : null;
}
/** {left: % còn lại, resetsAt: lúc dùng lại được}; null khi chưa có số liệu. */
function profileLeft(quota, model, now = Date.now()) {
  if (!quota || !Array.isArray(quota.windows) || !quota.windows.length) return null;
  const summarize = list => {
    const left = Math.min(...list.map(w => windowLeft(w, now)));
    // Nhiều cửa sổ cùng cạn (5 giờ và tuần) ⇒ phải chờ cái hồi muộn nhất.
    const waits = list.filter(w => windowLeft(w, now) < USABLE);
    return { left, resetsAt: waits.length && waits.every(w => w.resetsAt) ? Math.max(...waits.map(w => w.resetsAt)) : null };
  };
  const list = windowsFor(quota, model);
  if (list) return summarize(list);
  const groups = new Map();
  for (const w of quota.windows) groups.set(w.group || '', [...(groups.get(w.group || '') || []), w]);
  return [...groups.values()].map(summarize).sort((a, b) => b.left - a.left)[0];
}

class ProfileSwitcher {
  /**
   * @param {{profiles:{list:()=>any[]}, quotaOf:(id:string)=>any, busy?:()=>Set<string>, enabled?:()=>boolean, now?:()=>number}} o
   */
  constructor({ profiles, quotaOf, busy = () => new Set(), enabled = () => true, now = Date.now }) {
    Object.assign(this, { profiles, quotaOf, busy, enabled, now });
    this._blocked = new Map();   // "profile|nhóm model" → dùng lại lúc nào
  }
  _key(id, model) { return `${id}|${id.startsWith('agy:') ? (/claude|gpt|opus|sonnet/i.test(model || '') ? 'claude' : 'gemini') : ''}`; }
  left(id, model) {
    const now = this.now(), info = profileLeft(this.quotaOf(id), model, now), until = this._blocked.get(this._key(id, model)) || 0;
    if (until <= now) { this._blocked.delete(this._key(id, model)); return info; }
    return { left: 0, resetsAt: info && info.resetsAt && info.resetsAt > now ? info.resetsAt : until };
  }
  /** CLI vừa báo profile này hết hạn mức. */
  markOut(id, model) {
    const info = profileLeft(this.quotaOf(id), model, this.now());
    this._blocked.set(this._key(id, model), info && info.resetsAt && info.resetsAt > this.now() ? info.resetsAt : this.now() + COOLDOWN_MS);
  }
  /** Đăng nhập lại / đổi tài khoản ⇒ bỏ dấu đã hết. */
  clear(id) { for (const k of [...this._blocked.keys()]) if (k.startsWith(`${id}|`)) this._blocked.delete(k); }
  isOut(id, model) { const i = this.left(id, model); return !!i && i.left < EMPTY; }
  /**
   * Profile nên nhận việc: cùng loại, đã đăng nhập, chưa thử trong yêu cầu này, còn nhiều hạn mức nhất (ưu tiên profile chưa có
   * phiên nào chạy). Profile chưa rõ hạn mức xếp sau. null ⇒ không còn ai. `knownOnly`: chỉ nhận profile biết chắc còn hạn mức.
   */
  pick(kind, model, exclude = new Set(), { knownOnly = false } = {}) {
    const busy = this.busy();
    let best = null;
    for (const p of this.profiles.list()) {
      if (p.kind !== kind || !p.loggedIn || exclude.has(p.id)) continue;
      const info = this.left(p.id, model);
      if (info ? info.left < USABLE : knownOnly) continue;
      const score = (info ? 1000 + info.left : 0) - (busy.has(p.id) ? 500 : 0);
      if (!best || score > best.score) best = { profile: p, left: info ? Math.round(info.left) : null, score };
    }
    return best;
  }
  /** Profile cùng loại hồi sớm nhất: {name, at} hoặc null. */
  nextReset(kind, model) {
    let best = null;
    for (const p of this.profiles.list()) {
      if (p.kind !== kind || !p.loggedIn) continue;
      const info = this.left(p.id, model);
      if (info && info.left < USABLE && info.resetsAt && (!best || info.resetsAt < best.at)) best = { name: p.name, at: info.resetsAt };
    }
    return best;
  }
}

module.exports = { ProfileSwitcher, profileLeft, isQuotaError, EMPTY, USABLE, COOLDOWN_MS };

// Tính toán thuần cho dashboard Profile CLI (không React, có test ở tests/cli_dashboard.test.cjs).
import type { CliHistory, CliHistorySeries, CliQuota, CliQuotaWindow } from '../types';
import { quotaLeft, windowLeft, type CliQuotaMap } from './cliQuota';

/** 'now' = cửa sổ cạn nhất, tức là phần dùng được ngay; còn lại là đúng một cửa sổ hạn mức. */
export type WindowMode = 'now' | '5 giờ' | 'Tuần';
export const WINDOW_MODES: WindowMode[] = ['now', '5 giờ', 'Tuần'];
const HOUR = 3_600_000, DAY = 24 * HOUR;

export interface Picked { left: number; resetsAt: number | null; label: string; group: string; }

/** Số đại diện của profile theo chế độ xem; Antigravity có nhiều nhóm model ⇒ lấy nhóm còn nhiều nhất (giống quotaLeft). */
export function pickWindow(quota: CliQuota | null | undefined, mode: WindowMode, now: number): Picked | null {
  if (!quota) return null;
  const wins = quota.windows.filter(w => mode === 'now' || w.label === mode);
  if (!wins.length) return null;
  const tight = new Map<string, CliQuotaWindow>();
  for (const w of wins) {
    const g = w.group || '', cur = tight.get(g);
    if (!cur || windowLeft(w, now) < windowLeft(cur, now)) tight.set(g, w);
  }
  const best = tight.get('') || [...tight.values()].reduce((a, b) => (windowLeft(b, now) > windowLeft(a, now) ? b : a));
  return { left: Math.round(windowLeft(best, now)), resetsAt: best.resetsAt && best.resetsAt > now ? best.resetsAt : null, label: best.label, group: best.group || '' };
}

/** Giữa hai lần đọc cách nhau quá lâu mà số đã đổi thì không biết nó đổi lúc nào ⇒ để trống, không nối. */
const MAX_GAP = HOUR;
type Point = CliHistorySeries['points'][number];
/** Cửa sổ đã hồi sau lần đọc này và trước thời điểm t. */
const resetBetween = (p: Point, t: number) => p[1] !== null && p[1] < 100 && !!p[2] && p[2] > p[0] && p[2] <= t;

/** Các đoạn đường để vẽ: ngắt ở điểm null và khoảng không có số liệu, nhảy về 100% đúng giờ hồi, kéo tới hiện tại. */
export function chartSegments(points: CliHistorySeries['points'], now: number): [number, number][][] {
  const out: [number, number][][] = [];
  let seg: [number, number][] = [];
  let prev: Point | null = null;
  const cut = () => { if (seg.length) out.push(seg); seg = []; };
  for (const p of points) {
    const [t, left] = p;
    if (left === null) { cut(); prev = null; continue; }
    if (prev) {
      let from = prev[0], was = prev[1] as number;
      if (resetBetween(prev, t)) { seg.push([prev[2]!, was], [prev[2]!, 100]); from = prev[2]!; was = 100; }
      if (t - from > MAX_GAP && left !== was) cut();
    }
    seg.push([t, left]);
    prev = p;
  }
  if (prev) {
    const reset = resetBetween(prev, now);
    if (reset) seg.push([prev[2]!, prev[1] as number], [prev[2]!, 100]);
    if (now > prev[0]) seg.push([now, reset ? 100 : prev[1] as number]);
  }
  cut();
  return out;
}
/** Giá trị của đường tại thời điểm t (nội suy), null khi không có số liệu. */
export function valueAt(segments: [number, number][][], t: number): number | null {
  for (const s of segments) {
    if (t < s[0][0] || t > s[s.length - 1][0]) continue;
    for (let i = s.length - 1; i > 0; i--) if (s[i - 1][0] <= t) {
      const [a, va] = s[i - 1], [b, vb] = s[i];
      return b === a ? vb : va + (vb - va) * Math.min(1, (t - a) / (b - a));
    }
    return s[0][1];
  }
  return null;
}

export type Forecast =
  | { state: 'empty' }
  | { state: 'idle' }                                   // không tiêu trong khoảng vừa rồi
  | { state: 'runout'; at: number; perHour: number }    // cạn trước giờ hồi
  | { state: 'safe'; perHour: number; atReset: number } // với nhịp này vẫn còn khi hồi
  | null;                                               // chưa đủ số liệu

/** Dự báo theo nhịp tiêu gần đây: 1 giờ với cửa sổ 5 giờ, 24 giờ với cửa sổ tuần. */
export function forecast(series: CliHistorySeries | undefined, left: number, resetsAt: number | null, now: number): Forecast {
  if (left <= 0) return { state: 'empty' };
  if (!series) return null;
  const back = series.label === 'Tuần' ? DAY : HOUR;
  // Chỉ tính từ lần hồi / ngắt gần nhất; mức tăng nhỏ là nhiễu do nhiều phiên ghi xen nhau.
  let from = 0;
  series.points.forEach((p, i, all) => {
    const a = all[i - 1];
    if (p[1] === null) from = i + 1; else if (a && a[1] !== null && (p[1] > a[1] + 5 || resetBetween(a, p[0]))) from = i;
  });
  const pts = series.points.slice(from) as [number, number, number | null][];
  if (!pts.length || resetBetween(pts[pts.length - 1], now)) return null;
  const start = Math.max(pts[0][0], now - back), hours = (now - start) / HOUR;
  const was = valueAt([[...pts.map(p => [p[0], p[1]] as [number, number]), [now, left]]], start);
  // Nhịp của vài phút không nói được gì về cả cửa sổ.
  if (was === null || now - start < back * 0.15) return null;
  const perHour = (was - left) / hours;
  if (was - left < 1) return { state: 'idle' };
  const at = now + (left / perHour) * HOUR;
  if (resetsAt && at >= resetsAt) return { state: 'safe', perHour, atReset: Math.max(0, Math.round(left - perHour * ((resetsAt - now) / HOUR))) };
  return { state: 'runout', at, perHour };
}

export function findSeries(history: CliHistory | undefined, label: string, group: string): CliHistorySeries | undefined {
  return history?.series.find(s => s.label === label && s.group === group);
}

interface Prof { id: string; name: string; loggedIn: boolean }
export interface Advice { id: string; name: string; left: number; reason: 'expiring' | 'most'; resetsAt: number | null }
/**
 * Nên dùng profile nào trước: còn nhiều hạn mức dùng ngay; được cộng điểm khi hạn mức tuần còn nhiều mà sắp hồi
 * (không dùng thì phần còn lại mất). Bỏ qua profile đang chạy và profile còn dưới 10%.
 */
export function recommend(profiles: Prof[], quotas: CliQuotaMap, now: number, running: string[] = []): Advice | null {
  let best: (Advice & { score: number }) | null = null;
  for (const p of profiles) {
    const quota = quotas[p.id]?.quota, left = p.loggedIn ? quotaLeft(quota, now) : null;
    if (left === null || left < 10 || running.includes(p.id)) continue;
    const week = pickWindow(quota, 'Tuần', now);
    const soon = week && week.resetsAt && week.left >= 25 ? Math.max(0, 1 - (week.resetsAt - now) / (2 * DAY)) : 0;
    const score = left + soon * 40;
    if (!best || score > best.score) best = { id: p.id, name: p.name, left, score, reason: soon > 0 ? 'expiring' : 'most', resetsAt: soon > 0 ? week!.resetsAt : null };
  }
  if (!best) return null;
  const { score: _score, ...advice } = best;
  return advice;
}

export interface ResetItem { id: string; name: string; at: number; gain: number; x: number; lane: number }
/** Mốc hồi sắp tới trên một trục thời gian; nhãn đè nhau thì xuống hàng dưới. width = phần trục mà một nhãn chiếm (0–1). */
export function resetTimeline(profiles: Prof[], quotas: CliQuotaMap, mode: WindowMode, now: number, width = 0.16): { items: ResetItem[]; span: number; lanes: number } {
  const raw = profiles.flatMap(p => {
    const w = p.loggedIn ? pickWindow(quotas[p.id]?.quota, mode, now) : null;
    return w && w.resetsAt && w.left < 99 ? [{ id: p.id, name: p.name, at: w.resetsAt, gain: 100 - w.left }] : [];
  }).sort((a, b) => a.at - b.at);
  const far = raw.length ? raw[raw.length - 1].at - now : 0;
  const span = [5 * HOUR, 12 * HOUR, DAY, 3 * DAY, 7 * DAY, 31 * DAY].find(s => far <= s) || Math.max(far, HOUR);
  const ends: number[] = [];
  const items = raw.map(r => {
    const x = Math.min(1, (r.at - now) / span);
    // Nhãn nằm bên phải chấm, trừ sát mép phải thì nằm bên trái.
    const from = x + width > 1 ? x - width : x;
    let lane = ends.findIndex(e => e <= from);
    if (lane < 0) { lane = ends.length; ends.push(0); }
    ends[lane] = from + width + 0.01;
    return { ...r, x, lane };
  });
  return { items, span, lanes: ends.length };
}

/** Tổng sức còn lại: trung bình % và số "tài khoản đầy" tương đương. */
export function pool(profiles: Prof[], quotas: CliQuotaMap, mode: WindowMode, now: number): { avg: number; full: number; count: number } | null {
  const list = profiles.flatMap(p => { const w = p.loggedIn ? pickWindow(quotas[p.id]?.quota, mode, now) : null; return w ? [w.left] : []; });
  if (!list.length) return null;
  const sum = list.reduce((a, b) => a + b, 0);
  return { avg: Math.round(sum / list.length), full: Math.round(sum / 10) / 10, count: list.length };
}

export function compactNumber(n: number, lang = 'vi-VN'): string {
  const f = (v: number) => v.toLocaleString(lang, { maximumFractionDigits: v < 10 ? 1 : 0 });
  return n >= 1e9 ? `${f(n / 1e9)}B` : n >= 1e6 ? `${f(n / 1e6)}M` : n >= 1000 ? `${f(n / 1000)}K` : f(n);
}

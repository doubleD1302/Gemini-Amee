// Hạn mức CLI tự cập nhật: main đọc định kỳ (desktop/cli-watch.cjs) rồi đẩy sự kiện; mọi chỗ hiển thị dùng chung kho này.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { CliQuota, CliQuotaEntry } from '../types';

export type CliQuotaMap = Record<string, CliQuotaEntry>;

/** Phần trăm còn lại của cửa sổ; đã qua giờ đặt lại thì coi như đã hồi đầy. */
export function windowLeft(w: { usedPercent: number; resetsAt: number | null }, now: number): number {
  if (w.resetsAt && w.resetsAt <= now) return 100;
  return Math.max(0, Math.min(100, 100 - w.usedPercent));
}

/**
 * Một con số đại diện cho profile (thanh trái, ô chọn profile): cửa sổ cạn nhất của nhóm còn dùng được nhiều nhất.
 * Antigravity có hai nhóm model độc lập: nhóm Claude hết không có nghĩa là nhóm Gemini cũng hết.
 * null khi chưa có số liệu.
 */
export function quotaLeft(quota: CliQuota | null | undefined, now: number): number | null {
  if (!quota || !quota.windows.length) return null;
  const groups = new Map<string, number>();
  for (const w of quota.windows) {
    const g = w.group || '';
    groups.set(g, Math.min(groups.get(g) ?? 100, windowLeft(w, now)));
  }
  // Codex: nhóm '' là hạn mức chung, hết là dừng; hạn mức riêng từng model chỉ là phụ.
  return Math.round(groups.get('') ?? Math.max(...groups.values()));
}

/**
 * Một loại CLI trong dashboard Profile: profile đã đăng nhập trước, rồi theo tên (không xếp theo hạn mức, để thẻ không nhảy chỗ khi số thay đổi);
 * best = profile còn nhiều hạn mức nhất (null khi chưa có số liệu).
 */
export function groupProfiles<P extends { id: string; name: string; loggedIn: boolean }>(profiles: P[], quotas: CliQuotaMap, now: number): { list: P[]; signedIn: number; best: { id: string; name: string; left: number } | null } {
  const list = [...profiles].sort((a, b) => Number(b.loggedIn) - Number(a.loggedIn) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  let best: { id: string; name: string; left: number } | null = null;
  for (const p of list) {
    const left = p.loggedIn ? quotaLeft(quotas[p.id]?.quota, now) : null;
    if (left !== null && (!best || left > best.left)) best = { id: p.id, name: p.name, left };
  }
  return { list, signedIn: list.filter(p => p.loggedIn).length, best };
}

export function quotaLevel(left: number): 'low' | 'mid' | '' { return left < 10 ? 'low' : left < 30 ? 'mid' : ''; }

let current: CliQuotaMap = {};
const listeners = new Set<() => void>();
let connected = false;
function emit(next: CliQuotaMap) { current = next; for (const fn of listeners) fn(); }

function connect() {
  const api = typeof window !== 'undefined' ? window.studio?.cli : undefined;
  if (connected || !api?.onQuota || !api.quotas) return;
  connected = true;
  // Sự kiện đến trong lúc chờ ảnh chụp thì mới hơn ảnh chụp.
  const fresh = new Set<string>();
  api.onQuota(({ id, entry }) => {
    fresh.add(id);
    const next = { ...current };
    if (entry) next[id] = entry; else delete next[id];
    emit(next);
  });
  api.quotas().then(snap => {
    const next = { ...snap };
    for (const id of fresh) { if (current[id]) next[id] = current[id]; else delete next[id]; }
    emit(next);
  }).catch(() => undefined);
}
function subscribe(fn: () => void) { connect(); listeners.add(fn); return () => { listeners.delete(fn); }; }

/** Hạn mức mới nhất của mọi profile CLI. Không có bộ đếm riêng ở giao diện: main quyết định lúc nào đọc lại. */
export function useCliQuotas(): CliQuotaMap { return useSyncExternalStore(subscribe, () => current); }

/** Giờ hiện tại, cập nhật đều để dòng "đặt lại sau…" và "cập nhật … trước" tự chạy. */
export function useNow(everyMs = 15_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), everyMs); return () => window.clearInterval(id); }, [everyMs]);
  return now;
}

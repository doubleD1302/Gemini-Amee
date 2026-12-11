import type { CliQuotaEntry } from '../types';
import { t, getUiLanguage } from '../i18n';
import { quotaLeft, quotaLevel, useCliQuotas, useNow, windowLeft } from '../utils/cliQuota';

function resetIn(ts: number | null, now: number): string {
  if (!ts) return '';
  const ms = ts - now;
  if (ms <= 0) return t('đã đặt lại');
  const h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000);
  if (h >= 48) return t('sau {n} ngày', { n: Math.round(h / 24) });
  return h ? t('sau {h}g {m}p', { h, m }) : t('sau {m}p', { m: Math.max(1, m) });
}
function agoText(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return t('Vừa cập nhật');
  if (s < 3600) return t('Cập nhật {n} phút trước', { n: Math.max(1, Math.round(s / 60)) });
  return t('Cập nhật lúc {time}', { time: new Date(at).toLocaleString(getUiLanguage()) });
}

/** Thanh hạn mức của một profile. compact = một hàng ở đầu khung CLI. */
export function QuotaBars({ entry, compact = false }: { entry: CliQuotaEntry | undefined; compact?: boolean }) {
  const now = useNow();
  if (!entry) return <div className="cli-quota-note">{t('Đang đọc hạn mức…')}</div>;
  const { quota, error } = entry;
  if (!quota) return <div className="cli-quota-note err" title={error}>{compact ? t('Chưa đọc được hạn mức') : error}</div>;
  if (!quota.windows.length) {
    // OpenCode thường không có hạn mức (chỉ gói Go/Zen): ở đầu trang chỉ hiện dòng ngắn, chi tiết trong bảng Profile.
    if (compact) return <span className="cli-quota-note" title={quota.note}>{quota.today !== undefined ? t('Không có hạn mức') : t('Chưa có hạn mức')}</span>;
    return <div className="cli-quota-note">{quota.note || t('Chưa có hạn mức')}</div>;
  }
  // Gom theo nhóm (agy: "Gemini Models" / "Claude and GPT models").
  const groups = new Map<string, typeof quota.windows>();
  for (const w of quota.windows) { const g = w.group || ''; groups.set(g, [...(groups.get(g) || []), w]); }
  const updated = quota.at ? agoText(quota.at, now) : '';
  return (
    <div className={`cli-quota ${compact ? 'compact' : ''}`} title={compact ? updated : undefined}>
      {[...groups.entries()].map(([g, ws]) => (
        <div key={g || '_'} className="cli-quota-group">
          {g && !compact && <div className="cli-quota-group-name">{g}</div>}
          {ws.map((w, i) => {
            const left = windowLeft(w, now);
            return (
              <div key={i} className="cli-quota-row" title={`${g ? g + ' · ' : ''}${t(w.label)}: ${t('Đã dùng {n}%', { n: Math.round(100 - left) })}${w.resetsAt ? ` · ${t('đặt lại {time}', { time: new Date(w.resetsAt).toLocaleString(getUiLanguage()) })}` : ''}`}>
                <span className="cli-quota-label">{compact && g ? `${g.split(' ')[0]} · ` : ''}{t(w.label)}</span>
                <span className="cli-quota-track"><span className={`cli-quota-fill ${quotaLevel(left)}`} style={{ width: `${left}%` }} /></span>
                <span className="cli-quota-num">{t('còn {n}%', { n: Math.round(left) })}</span>
                {!compact && <span className="cli-quota-reset">{resetIn(w.resetsAt, now)}</span>}
              </div>
            );
          })}
        </div>
      ))}
      {!compact && <div className="cli-quota-updated" title={error || quota.source}>{updated}{error ? ` · ${t('lần đọc mới nhất bị lỗi')}` : ''}</div>}
    </div>
  );
}

/** Con số "còn N%" của profile, dùng cạnh tên phiên CLI ở thanh trái. */
export function QuotaChip({ profileId }: { profileId: string | undefined }) {
  const entry = useCliQuotas()[profileId || ''];
  const now = useNow();
  const left = entry ? quotaLeft(entry.quota, now) : null;
  if (left === null) return null;
  return <span className={`cli-quota-chip ${quotaLevel(left)}`} title={t('Hạn mức còn lại của profile {name}', { name: (profileId || '').replace(/^[^:]+:/, '') })}>{left}%</span>;
}

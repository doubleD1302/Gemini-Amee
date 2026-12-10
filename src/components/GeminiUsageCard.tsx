import { useState } from 'react';
import { getUiLanguage, t } from '../i18n';
import type { GeminiUsage } from '../types';

export function GeminiUsageCard({ connected }: { connected: boolean }) {
  const [usage, setUsage] = useState<GeminiUsage | null>(null);
  const [checking, setChecking] = useState(false);
  async function refresh() {
    setChecking(true);
    setUsage(null);
    try {
      setUsage(await window.studio.geminiUsage?.(getUiLanguage()) ?? { error: 'unavailable' });
    } catch { setUsage({ error: 'unavailable' }); }
    finally { setChecking(false); }
  }
  return (
    <section className="connection-card gemini-usage" aria-busy={checking}>
      <header><strong>{t('Hạn mức Gemini Web')}</strong>
        <button className="outline-button compact" disabled={checking || !connected} onClick={refresh}>
          {checking ? t('Đang kiểm tra…') : t('Kiểm tra hạn mức')}
        </button>
      </header>
      <div aria-live="polite" className="usage-details">
        {!connected ? <small>{t('Mở tab Gemini đã ghép nối để kiểm tra hạn mức.')}</small>
          : usage && ('error' in usage ? <small>{usage.error === 'offline' ? t('Mở tab Gemini đã ghép nối để kiểm tra hạn mức.')
            : usage.error === 'timeout' ? t('Tab chưa phản hồi. Tải lại Amee Bridge và tab Gemini rồi thử lại.')
            : t('Chưa đọc được hạn mức. Kiểm tra tài khoản ở Gemini → Cài đặt → Hạn mức sử dụng.')}</small>
          : <>
            {(['session', 'week'] as const).map(key => <div className="usage-window" key={key}>
              <strong>{key === 'session' ? t('5 giờ') : t('Hằng tuần')}</strong>
              <span>{usage[key].used === null ? '—' : t('Đã dùng {n}%', { n: usage[key].used })}</span>
              <small>{usage[key].reset || t('Gemini chưa hiển thị thời gian đặt lại.')}</small>
            </div>)}
            <small>{t('Lần kiểm tra')} · {new Date(usage.checkedAt).toLocaleString(getUiLanguage())} · {usage.zone}</small>
          </>)}
      </div>
    </section>
  );
}

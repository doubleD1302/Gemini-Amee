import { useCallback, useEffect, useRef, useState } from 'react';
import { getUiLanguage, t } from '../i18n';
import type { GeminiUsage } from '../types';

// Mỗi lần đọc phải mở tạm một tab /usage trong trình duyệt, nên chỉ tự đọc khi thẻ này đang hiện và số liệu đã quá 10 phút.
const AUTO_MS = 10 * 60_000;
let lastUsage: GeminiUsage | null = null;
let lastCheck = 0;

export function GeminiUsageCard({ connected }: { connected: boolean }) {
  const [usage, setUsage] = useState<GeminiUsage | null>(lastUsage);
  const [checking, setChecking] = useState(false);
  const busy = useRef(false);
  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    lastCheck = Date.now();
    setChecking(true);
    let next: GeminiUsage;
    try { next = await window.studio.geminiUsage?.(getUiLanguage()) ?? { error: 'unavailable' }; } catch { next = { error: 'unavailable' }; }
    // Lần đọc lỗi không xoá số liệu đang có.
    if (!('error' in next) || !lastUsage || 'error' in lastUsage) lastUsage = next;
    setUsage(lastUsage);
    setChecking(false);
    busy.current = false;
  }, []);
  useEffect(() => {
    if (!connected) return undefined;
    const auto = () => { if (document.visibilityState === 'visible' && Date.now() - lastCheck >= AUTO_MS) void refresh(); };
    auto();
    const id = window.setInterval(auto, 30_000);
    return () => window.clearInterval(id);
  }, [connected, refresh]);
  return (
    <section className="connection-card gemini-usage" aria-busy={checking}>
      <header><strong>{t('Hạn mức Gemini Web')}</strong>
        <button className="outline-button compact" disabled={checking || !connected} onClick={() => void refresh()}>
          {checking ? t('Đang kiểm tra…') : t('Cập nhật ngay')}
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

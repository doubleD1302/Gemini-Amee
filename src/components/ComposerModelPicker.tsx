import { useEffect, useRef, useState } from 'react';
import { Brain, Check, ChevronDown, LoaderCircle, RefreshCw, TriangleAlert } from 'lucide-react';
import type { GeminiModelState } from '../types';
import { t } from '../i18n';

/**
 * Chọn model + cấp độ tư duy NGAY TRONG khung nhập (kiểu app Claude).
 * Danh sách lấy THẬT từ menu chế độ của Gemini Web (Tự động / Hydrogen / Neon / Carbon … và Thấp / Trung bình / Cao);
 * chọn ở đây thì extension đổi luôn trên Gemini Web, đổi tay trên Gemini Web thì Amee cập nhật theo.
 */
export function ComposerModelPicker({ connected, modelState, onSelectModel, onSelectThinking, onScan }: {
  connected: boolean;
  modelState: GeminiModelState;
  onSelectModel: (id: string) => void;
  onSelectThinking: (level: string) => void;
  onScan: () => void;
}) {
  const [open, setOpen] = useState<null | 'model' | 'thinking'>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const scannedRef = useRef(false);

  const models = modelState.available || [];
  const levels = modelState.thinkingLevels || [];
  const syncing = modelState.syncStatus === 'syncing';
  const hasError = modelState.syncStatus === 'error' && Boolean(modelState.syncError);
  const current = modelState.current || modelState.desired || '';
  const thinking = modelState.thinkingCurrent || modelState.thinkingDesired || '';
  const isAutoMode = /^(?:tự động|auto)$/i.test(current.trim());

  // Khi đổi model khác → cho phép tự quét lại danh sách cấp độ tư duy khi mở menu.
  useEffect(() => {
    scannedRef.current = false;
  }, [current]);

  // Lần đầu mở menu khi chưa có danh sách → tự quét từ Gemini Web.
  useEffect(() => {
    if (!open) scannedRef.current = false;
    const needsScan = open === 'thinking' ? !levels.length : !models.length;
    if (open && connected && needsScan && !syncing && !scannedRef.current) {
      scannedRef.current = true;
      onScan();
    }
  }, [open, connected, models.length, levels.length, syncing, onScan]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const isSel = (id: string, label: string) => {
    const c = current.toLowerCase();
    return !!c && (id.toLowerCase() === c || label.toLowerCase() === c);
  };

  return (
    <div className="cmp-picker" ref={rootRef}>
      <button
        type="button"
        className={`cmp-btn ${open === 'model' ? 'on' : ''}`}
        onClick={() => setOpen(o => (o === 'model' ? null : 'model'))}
        title={connected ? t('Chọn model trên Gemini Web') : t('Chưa kết nối Gemini Web — chọn trước, sẽ đồng bộ khi kết nối')}
        aria-haspopup="menu"
        aria-expanded={open === 'model'}
      >
        {syncing && <LoaderCircle size={12} className="spin" />}
        <span className="cmp-btn-label">{current || (connected ? 'Model' : t('Chưa kết nối'))}</span>
        <ChevronDown size={12} />
      </button>

      {(connected || levels.length > 0 || thinking) && (
        <button
          type="button"
          className={`cmp-btn thinking ${open === 'thinking' ? 'on' : ''}`}
          onClick={() => setOpen(o => (o === 'thinking' ? null : 'thinking'))}
          title={hasError ? modelState.syncError : t('Cấp độ tư duy trên Gemini Web')}
          aria-haspopup="menu"
          aria-expanded={open === 'thinking'}
        >
          {syncing && open === 'thinking' ? <LoaderCircle size={12} className="spin" /> : <Brain size={12} />}
          <span className="cmp-btn-label">{thinking || t('Tư duy')}</span>
          <ChevronDown size={12} />
        </button>
      )}

      {open === 'model' && (
        <div className="cmp-menu" role="menu" aria-label={t('Model trên Gemini Web')}>
          <div className="cmp-menu-head">
            <span>{t('Model trên Gemini Web')}</span>
            <button type="button" className="cmp-icon-btn" onClick={onScan} disabled={!connected || syncing} title={t('Tải lại danh sách từ Gemini Web')}>
              <RefreshCw size={12} className={syncing ? 'spin' : ''} />
            </button>
          </div>
          {models.length === 0 && (
            <div className="cmp-empty">
              {connected ? (syncing ? t('Đang đọc menu chế độ trên Gemini Web…') : t('Chưa có danh sách. Bấm ↻ để tải từ Gemini Web.')) : t('Kết nối extension để tải danh sách model thật từ Gemini Web.')}
            </div>
          )}
          {models.map(m => (
            <button
              key={m.id || m.label}
              type="button"
              role="menuitemradio"
              aria-checked={isSel(m.id, m.label)}
              className={`cmp-item ${isSel(m.id, m.label) ? 'on' : ''}`}
              onClick={() => { onSelectModel(m.id || m.label); setOpen(null); }}
            >
              <span className="cmp-item-text">
                <strong>{m.label}</strong>
                {m.description && <small>{m.description}</small>}
              </span>
              {isSel(m.id, m.label) && <Check size={14} />}
            </button>
          ))}
          {levels.length > 0 && (
            <>
              <div className="cmp-sep" />
              <div className="cmp-menu-head"><span>{t('Cấp độ tư duy')}</span></div>
              <div className="cmp-levels">
                {levels.map(l => (
                  <button
                    key={l.label}
                    type="button"
                    className={`cmp-level ${l.selected || l.label === thinking ? 'on' : ''}`}
                    onClick={() => { onSelectThinking(l.label); setOpen(null); }}
                    title={l.description}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </>
          )}
          {modelState.syncStatus === 'error' && modelState.syncError && (
            <div className="cmp-error"><TriangleAlert size={12} /> {modelState.syncError}</div>
          )}
        </div>
      )}

      {open === 'thinking' && (
        <div className="cmp-menu narrow" role="menu" aria-label={t('Cấp độ tư duy')}>
          <div className="cmp-menu-head">
            <span>{t('Cấp độ tư duy')}</span>
            <button type="button" className="cmp-icon-btn" onClick={onScan} disabled={!connected || syncing} title={t('Tải lại danh sách từ Gemini Web')}>
              <RefreshCw size={12} className={syncing ? 'spin' : ''} />
            </button>
          </div>
          {hasError ? (
            <div className="cmp-error"><TriangleAlert size={12} /> {modelState.syncError}</div>
          ) : levels.length === 0 && (
            <div className="cmp-empty">
              {!connected
                ? t('Kết nối extension để tải cấp độ tư duy.')
                : syncing
                ? t('Đang đọc cấp độ tư duy trên Gemini Web…')
                : isAutoMode
                ? t('Chế độ Tự động không chỉnh riêng cấp độ tư duy. Hãy chọn model cụ thể trước.')
                : t('Gemini chưa hiển thị cấp độ cho model này.')}
            </div>
          )}
          {levels.map(l => (
            <button
              key={l.label}
              type="button"
              role="menuitemradio"
              aria-checked={l.label === thinking}
              className={`cmp-item ${l.label === thinking ? 'on' : ''}`}
              onClick={() => { onSelectThinking(l.label); setOpen(null); }}
            >
              <span className="cmp-item-text">
                <strong>{l.label}</strong>
                {l.description && <small>{l.description}</small>}
              </span>
              {l.label === thinking && <Check size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Keyboard, RotateCcw, X } from 'lucide-react';
import { t } from '../i18n';
import { SHORTCUTS, comboFromEvent, combosFor, findShortcut, formatCombo, type ShortcutId, type ShortcutOverrides } from '../utils/shortcuts';
import './ShortcutSettings.css';

interface Props {
  shortcuts: ShortcutOverrides;
  onChange: (shortcuts: ShortcutOverrides) => void;
  onOpen: () => void;
}

export function ShortcutSettings({ shortcuts, onChange, onOpen }: Props) {
  const [recording, setRecording] = useState<ShortcutId | null>(null);
  const [error, setError] = useState('');

  function record(event: KeyboardEvent<HTMLButtonElement>, id: ShortcutId) {
    if (recording !== id || event.key === 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat || event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      setRecording(null);
      setError('');
      return;
    }
    if (['Shift', 'Control', 'Meta', 'Alt'].includes(event.key)) return;
    const combo = comboFromEvent(event.nativeEvent);
    if (!combo) {
      setError(t('Dùng Ctrl/⌘ với một chữ, số hoặc /. Có thể thêm Shift. Các phím sửa văn bản thông dụng được giữ riêng.'));
      return;
    }
    const conflict = findShortcut(combo, shortcuts, id);
    if (conflict) {
      setError(t('{combo} đang dùng cho “{action}”.', { combo: formatCombo(combo), action: t(conflict.label) }));
      return;
    }
    onChange({ ...shortcuts, [id]: combo });
    setRecording(null);
    setError('');
  }

  return (
    <section className="settings-section shortcut-settings" aria-labelledby="settings-shortcuts">
      <h5 id="settings-shortcuts">{t('Lối tắt')}</h5>
      <p className="agent-rules-note">{t('Chọn một lối tắt rồi nhấn tổ hợp mới. Esc để huỷ.')}</p>
      <ul className="shortcut-list">
        {SHORTCUTS.map(({ id, label }) => (
          <li key={id}>
            <div className="shortcut-edit-row">
              <span>{t(label)}</span>
              <button type="button" className="agent-btn small shortcut-key" aria-label={t('Đổi phím tắt cho {action}', { action: t(label) })}
                aria-pressed={recording === id}
                onClick={() => { setRecording(id); setError(''); }}
                onBlur={() => { setRecording(null); setError(''); }}
                onKeyDown={event => record(event, id)}>
                {recording === id ? t('Nhấn tổ hợp…') : combosFor(id, shortcuts).map(formatCombo).join(' / ')}
              </button>
            </div>
            {recording === id && error && <p className="shortcut-error" role="alert">{error}</p>}
          </li>
        ))}
      </ul>
      <div className="agent-row">
        <button type="button" className="agent-btn" onClick={onOpen}><Keyboard size={13} /> {t('Bảng phím tắt')}</button>
        <button type="button" className="agent-btn ghost" disabled={!Object.keys(shortcuts).length}
          onClick={() => { onChange({}); setRecording(null); setError(''); }}><RotateCcw size={13} /> {t('Khôi phục phím mặc định')}</button>
      </div>
    </section>
  );
}

export function ShortcutDialog({ open, shortcuts, onClose }: { open: boolean; shortcuts: ShortcutOverrides; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (open && dialog && !dialog.open) dialog.showModal();
    if (!open && dialog?.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} className="shortcut-dialog" aria-labelledby="shortcut-dialog-title" onCancel={event => { event.preventDefault(); onClose(); }}>
      <header>
        <h2 id="shortcut-dialog-title">{t('Bảng phím tắt')}</h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label={t('Đóng')} autoFocus><X size={18} /></button>
      </header>
      <ul className="shortcut-list">
        {SHORTCUTS.map(({ id, label }) => (
          <li key={id}>
            <span>{t(label)}</span>
            <span className="shortcut-combos">{combosFor(id, shortcuts).map(combo => <kbd key={combo}>{formatCombo(combo)}</kbd>)}</span>
          </li>
        ))}
      </ul>
    </dialog>
  );
}

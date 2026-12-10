import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Archive, ChevronRight, Copy, ExternalLink, FolderInput, FolderOpen, Pencil, Pin, PinOff, TerminalSquare, Trash2, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { t } from '../i18n';
import { actionForKey, type SessionMenuAction, type SessionMenuItem } from '../utils/sessionMenu';
import './SessionMenu.css';

const ICONS: Record<SessionMenuAction, ReactNode> = {
  open: <ExternalLink size={14} />,
  reveal: <FolderOpen size={14} />,
  pin: <Pin size={14} />,
  rename: <Pencil size={14} />,
  fork: <Copy size={14} />,
  move: <FolderInput size={14} />,
  cli: <TerminalSquare size={14} />,
  archive: <Archive size={14} />,
  delete: <Trash2 size={14} />,
  close: <X size={14} />
};

export interface MoveTarget { id: string; name: string }

/**
 * Menu "⋯" của một phiên ở thanh trái. Đặt cố định theo nút mở (không bị thanh trái cắt), tự lật lên khi gần đáy,
 * đóng khi bấm ra ngoài / Esc / cuộn; phím tắt theo chữ hiển thị bên phải mỗi mục.
 */
export function SessionMenu({ anchor, items, moveTargets = [], onAction, onMove, onClose, label }: {
  anchor: DOMRect;
  items: SessionMenuItem[];
  moveTargets?: MoveTarget[];
  onAction: (action: SessionMenuAction) => void;
  onMove?: (projectId: string) => void;
  onClose: () => void;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: anchor.right + 4, top: anchor.top });
  const [subOpen, setSubOpen] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    // Mở ngay dưới nút "⋯", căn mép phải với nút; không đủ chỗ thì lật lên trên.
    let left = Math.min(anchor.right - r.width, vw - r.width - 8);
    left = Math.max(8, left);
    let top = anchor.bottom + 4;
    if (top + r.height > vh - 8) top = Math.max(8, anchor.top - r.height - 4);
    setPos({ left, top });
  }, [anchor]);

  useEffect(() => {
    const onDown = (e: Event) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); if (subOpen) setSubOpen(false); else onClose(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const action = actionForKey(items, e.key);
      if (action) { e.preventDefault(); e.stopPropagation(); onAction(action); }
    };
    const onScroll = (e: Event) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onClose);
    document.addEventListener('scroll', onScroll, true);
    ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onClose);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [items, onAction, onClose, subOpen]);

  // ↑/↓ di chuyển giữa các mục bật được.
  const onMenuKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const buttons = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('.smenu-main > button:not(:disabled)') || []);
    if (!buttons.length) return;
    e.preventDefault();
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'ArrowDown' ? (i + 1) % buttons.length : (i - 1 + buttons.length) % buttons.length;
    buttons[next].focus();
  };

  return (
    <div ref={ref} className="smenu" role="menu" aria-label={label} style={{ left: pos.left, top: pos.top }} onKeyDown={onMenuKey}>
      <div className="smenu-main">
        {items.map(item => (
          <SessionMenuRow
            key={item.id}
            item={item}
            open={item.submenu ? subOpen : false}
            onClick={() => {
              if (item.disabled) return;
              if (item.submenu) { setSubOpen(o => !o); return; }
              onAction(item.id);
            }}
            onHover={() => { if (item.submenu && !item.disabled) setSubOpen(true); else if (!item.submenu) setSubOpen(false); }}
          />
        ))}
      </div>
      {subOpen && (
        <div className="smenu-sub" role="menu" aria-label={t('Chuyển sang dự án')}>
          {moveTargets.length === 0 && <div className="smenu-empty">{t('Chưa có dự án đã lưu nào khác')}</div>}
          {moveTargets.map(p => (
            <button key={p.id} type="button" role="menuitem" className="smenu-item" onClick={() => onMove?.(p.id)} title={p.name}>
              <span className="smenu-label">{p.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SessionMenuRow({ item, open, onClick, onHover }: { item: SessionMenuItem; open: boolean; onClick: () => void; onHover: () => void }) {
  return (
    <>
      {item.separatorBefore && <div className="smenu-sep" role="separator" />}
      <button
        type="button"
        role="menuitem"
        className={`smenu-item ${item.danger ? 'danger' : ''} ${open ? 'open' : ''}`}
        disabled={item.disabled}
        aria-haspopup={item.submenu ? 'menu' : undefined}
        aria-expanded={item.submenu ? open : undefined}
        title={item.hint ? t(item.hint) : undefined}
        onClick={onClick}
        onMouseEnter={onHover}
      >
        <span className="smenu-ico">{item.id === 'pin' && item.label === 'Bỏ ghim' ? <PinOff size={14} /> : ICONS[item.id]}</span>
        <span className="smenu-label">{t(item.label)}</span>
        {item.submenu ? <ChevronRight size={14} className="smenu-chev" /> : item.shortcut ? <kbd className="smenu-key">{item.shortcut === 'Backspace' ? '⌫' : item.shortcut}</kbd> : null}
      </button>
    </>
  );
}

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X, GripVertical, Columns2, RotateCcw } from 'lucide-react';
import { getUiLanguage } from '../../i18n';
import { errText } from '../types';
import './lab.css';

export const tr = (vi: string, en: string) => (getUiLanguage() === 'en' ? en : vi);
export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className="lab"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header>
        <b>{title}</b>
        <button className="st-tool" aria-label={tr('Đóng', 'Close')} onClick={close}>
          <X size={17} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Action({
  run,
  children,
  disabled = false,
}: {
  run: () => Promise<unknown>;
  children: ReactNode;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <>
      <button
        type="button"
        className="st-btn cta"
        disabled={busy || disabled}
        onClick={async () => {
          setBusy(true);
          setError('');
          try {
            await run();
          } catch (e) {
            setError(errText(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? '…' : children}
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
export function Range({
  name,
  v,
  min,
  max,
  step = 1,
  set,
}: {
  name: string;
  v: number;
  min: number;
  max: number;
  step?: number;
  set: (v: number) => void;
}) {
  return (
    <label className="lab-slider">
      {name}
      <input
        aria-label={name}
        type="range"
        value={v}
        min={min}
        max={max}
        step={step}
        onChange={(e) => set(+e.target.value)}
      />
      <output>{+v.toFixed(3)}</output>
    </label>
  );
}

const initial = { chat: 300, inspector: 280, timeline: 0, swap: false };
type Panel = 'chat' | 'inspector' | 'timeline';
export function useLayout(kind: string) {
  const key = 'gps.workspace.panels.' + kind;
  const [layout, set] = useState(() => {
    try {
      return { ...initial, ...JSON.parse(localStorage.getItem(key) || '{}') } as typeof initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(layout));
    } catch {
      /* session only */
    }
  }, [layout, key]);
  const drag = useRef<{ name: Panel; x: number; y: number; size: number } | null>(null);
  const grip = (name: Panel) => {
    const bottom = name === 'timeline',
      horizontal = (name === 'chat') !== layout.swap;
    return (
      <div
        className={'lab-resize ' + (bottom ? 'bottom' : '')}
        role="separator"
        aria-orientation={bottom ? 'horizontal' : 'vertical'}
        title={tr('Kéo để đổi cỡ, bấm đúp để đặt lại', 'Drag to resize, double-click to reset')}
        onDoubleClick={() => set({ ...layout, [name]: initial[name] })}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = {
            name,
            x: e.clientX,
            y: e.clientY,
            size: bottom ? e.currentTarget.nextElementSibling!.clientHeight : layout[name],
          };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || d.name !== name) return;
          const size = d.size + (bottom ? d.y - e.clientY : (horizontal ? 1 : -1) * (e.clientX - d.x));
          set({
            ...layout,
            [name]: Math.max(bottom ? 84 : 210, Math.min(bottom ? innerHeight * 0.55 : innerWidth * 0.4, size)),
          });
        }}
        onLostPointerCapture={() => (drag.current = null)}
      >
        <GripVertical size={12} />
      </div>
    );
  };
  const bar = (
    <>
      <button
        className="st-tool"
        title={tr('Đổi bên hai bảng', 'Swap panels')}
        onClick={() => set({ ...layout, swap: !layout.swap })}
      >
        <Columns2 size={14} />
      </button>
      <button className="st-tool" title={tr('Đặt lại bố cục', 'Reset layout')} onClick={() => set(initial)}>
        <RotateCcw size={13} />
      </button>
    </>
  );
  return { layout, grip, bar };
}

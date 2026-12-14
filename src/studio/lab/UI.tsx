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
  secondary = false,
  run,
  children,
  disabled = false,
}: {
  secondary?: boolean;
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
        className={secondary ? 'st-btn' : 'st-btn cta'}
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
  const [dragging, setDragging] = useState(false);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  useEffect(() => {
    if (dragging) return;
    try {
      localStorage.setItem(key, JSON.stringify(layout));
    } catch {
      /* session only */
    }
  }, [layout, key, dragging]);
  const drag = useRef<{ name: Panel; x: number; y: number; size: number } | null>(null);
  const grip = (name: Panel) => {
    const bottom = name === 'timeline',
      horizontal = (name === 'chat') !== layout.swap;
    const clamp = (size: number) =>
      Math.round(Math.max(bottom ? 84 : 210, Math.min(bottom ? innerHeight * 0.55 : innerWidth * 0.34, size)));
    const resize = (size: number) => set((prev) => (prev[name] === size ? prev : { ...prev, [name]: size }));
    return (
      <div
        className={'lab-resize ' + (bottom ? 'bottom' : '')}
        role="separator"
        tabIndex={0}
        aria-label={
          bottom
            ? tr('Chiều cao dòng thời gian', 'Timeline height')
            : name === 'chat'
              ? tr('Chiều rộng khung chat', 'Chat width')
              : tr('Chiều rộng thuộc tính', 'Inspector width')
        }
        aria-valuenow={layout[name]}
        aria-valuemax={Math.round(bottom ? innerHeight * 0.55 : innerWidth * 0.4)}
        onKeyDown={(e) => {
          const keys = bottom
            ? ['ArrowDown', 'ArrowUp']
            : horizontal
              ? ['ArrowLeft', 'ArrowRight']
              : ['ArrowRight', 'ArrowLeft'];
          if (!keys.includes(e.key) && e.key !== 'Home') return;
          e.preventDefault();
          e.stopPropagation();
          const current = layout[name] || e.currentTarget.nextElementSibling!.clientHeight;
          resize(e.key === 'Home' ? initial[name] : clamp(current + (e.key === keys[1] ? 12 : -12)));
        }}
        aria-orientation={bottom ? 'horizontal' : 'vertical'}
        title={tr('Kéo để đổi cỡ, bấm đúp để đặt lại', 'Drag to resize, double-click to reset')}
        onDoubleClick={() => set({ ...layout, [name]: initial[name] })}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          drag.current = {
            name,
            x: e.clientX,
            y: e.clientY,
            size: bottom
              ? e.currentTarget.nextElementSibling!.clientHeight
              : (name === 'chat' ? e.currentTarget.previousElementSibling : e.currentTarget.nextElementSibling)!
                  .clientWidth,
          };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || d.name !== name) return;
          const size = d.size + (bottom ? d.y - e.clientY : (horizontal ? 1 : -1) * (e.clientX - d.x));
          cancelAnimationFrame(frame.current);
          frame.current = requestAnimationFrame(() => resize(clamp(size)));
        }}
        onLostPointerCapture={() => {
          drag.current = null;
          setDragging(false);
        }}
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

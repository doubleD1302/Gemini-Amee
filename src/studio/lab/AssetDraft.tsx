import { useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Box,
  Check,
  Circle,
  Cylinder,
  Grid2X2,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  SquareDashed,
} from 'lucide-react';
import { tr } from './UI';
import type { Op } from '../types';

export type Size = [number, number];
export type Solid = 'empty' | 'box' | 'sphere' | 'cylinder';
export const validSize = (size: Size) => size.every((n) => Number.isInteger(n) && n > 0 && n <= 4096);
const bound = (n: number) => Math.min(4096, Math.max(1, Math.round(n)));
export function initialOps(size: Size, fill: string, solid: Solid, image: boolean): Op[] {
  if (image) return fill ? [{ op: 'draw', shapes: [{ shape: 'rect', x: 0, y: 0, w: size[0], h: size[1], fill }] }] : [];
  if (solid === 'empty') return [];
  return [{ op: 'add_part', src: { kind: solid }, t: [0, 0, 0.5] }];
}

export function Dimensions({
  size,
  setSize,
  fill,
  setFill,
}: {
  size: Size;
  setSize: (next: Size) => void;
  fill: string;
  setFill: (v: string) => void;
}) {
  const [w, h] = size;
  const swap = tr('Đổi chiều rộng và chiều cao', 'Swap width and height');
  return (
    <>
      <div className="draft-label">
        {tr('Kích thước', 'Dimensions')} <span>px</span>
      </div>
      <div className="draft-sizes">
        {size.map((value, i) => (
          <label key={i}>
            <span>{i ? 'H' : 'W'}</span>
            <input
              type="number"
              aria-label={i ? tr('Chiều cao', 'Height') : tr('Chiều rộng', 'Width')}
              min={1}
              max={4096}
              value={value || ''}
              onChange={(e) => setSize(i ? [w, +e.target.value] : [+e.target.value, h])}
            />
          </label>
        ))}
        <button type="button" aria-label={swap} title={swap} className="st-tool" onClick={() => setSize([h, w])}>
          <ArrowLeftRight size={15} />
        </button>
      </div>
      {!validSize(size) && <small role="alert">{tr('Mỗi cạnh từ 1 đến 4096 px.', 'Use 1 to 4096 px per side.')}</small>}
      <div className="draft-presets">
        {[16, 32, 48, 64, 96, 128, 256, 512].map((v) => (
          <button
            type="button"
            key={v}
            className="st-tool"
            aria-pressed={w === v && h === v}
            title={v + ' × ' + v + ' px'}
            onClick={() => setSize([v, v])}
          >
            {v}
          </button>
        ))}
      </div>
      <div className="draft-label">{tr('Nền', 'Background')}</div>
      <div className="draft-colors">
        {['', '#ffffff', '#15171f', '#343e70', '#24625c'].map((color) => (
          <button
            type="button"
            key={color}
            style={{ backgroundColor: color }}
            className={color ? '' : 'draft-clear'}
            title={color || tr('Trong suốt', 'Transparent')}
            aria-label={color || tr('Trong suốt', 'Transparent')}
            aria-pressed={fill === color}
            onClick={() => setFill(color)}
          >
            {fill === color && <Check size={15} color={color === '#ffffff' ? '#16191c' : 'white'} />}
          </button>
        ))}
        <input
          type="color"
          title={tr('Màu tuỳ chỉnh', 'Custom color')}
          aria-label={tr('Màu tuỳ chỉnh', 'Custom color')}
          value={fill || '#777777'}
          onChange={(e) => setFill(e.target.value)}
        />
      </div>
    </>
  );
}

export function Artboard({ size, setSize, fill }: { size: Size; setSize: (v: Size) => void; fill: string }) {
  const [w, h] = size.map(bound);
  const view = useRef<HTMLDivElement>(null);
  const [area, measure] = useState<Size>([500, 400]);
  const [zoom, scale] = useState<number | null>(null);
  const [grid, toggle] = useState(false);
  const [drag, resize] = useState<{ w: number; h: number; x: number; y: number; k: number } | null>(null);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) => measure([e.contentRect.width, e.contentRect.height]));
    observer.observe(view.current!);
    return () => observer.disconnect();
  }, []);
  // Reserve space for dimension labels and the floating zoom controls.
  const available = Math.min(
    (area[0] - 112) / w,
    (area[1] - 156) / h,
    Math.max(460, area[1] * 0.69) / Math.max(w, h),
    16,
  );
  const fit = Math.max(0.01, available >= 4 ? Math.floor(available) : available);
  const k = drag?.k ?? zoom ?? fit;
  const control = (label: string, icon: React.ReactNode, onClick: () => void, active?: boolean) => (
    <button className="st-tool" type="button" title={label} aria-label={label} onClick={onClick} aria-pressed={active}>
      {icon}
    </button>
  );
  return (
    <div className={'draft-view' + (drag ? ' resizing' : '')} ref={view}>
      <div className="draft-scroll">
        <div className="draft-board" style={{ width: Math.max(1, w * k), height: Math.max(1, h * k) }}>
          <div className="draft-clear" style={{ background: fill || undefined }} />
          {grid && (
            <div
              className="draft-grid"
              style={{
                backgroundSize: Math.max(1, Math.ceil(8 / k)) * k + 'px ' + Math.max(1, Math.ceil(8 / k)) * k + 'px',
              }}
            />
          )}
          <span className="draft-width">{w} px</span>
          <span className="draft-height">{h} px</span>
          <i />
          <i />
          <i />
          <button
            type="button"
            className="draft-handle"
            title={tr('Kéo để đổi kích thước', 'Drag to resize')}
            aria-label={tr('Đổi kích thước bằng phím mũi tên', 'Resize with arrow keys')}
            onKeyDown={(e) => {
              const inc = e.shiftKey ? 8 : 1;
              if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
              e.preventDefault();
              setSize([
                bound(w + (e.key === 'ArrowLeft' ? -inc : e.key === 'ArrowRight' ? inc : 0)),
                bound(h + (e.key === 'ArrowUp' ? -inc : e.key === 'ArrowDown' ? inc : 0)),
              ]);
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              resize({ x: e.clientX, y: e.clientY, k, w, h });
            }}
            onPointerMove={(e) => {
              if (!drag || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const width = bound(drag.w + (2 * (e.clientX - drag.x)) / drag.k);
              const height = bound(
                e.shiftKey ? (width * drag.h) / drag.w : drag.h + (2 * (e.clientY - drag.y)) / drag.k,
              );
              if (width !== w || height !== h) setSize([width, height]);
            }}
            onLostPointerCapture={() => resize(null)}
          />
        </div>
      </div>
      <div className="draft-zoom">
        {control(tr('Thu nhỏ', 'Zoom out'), <Minus size={14} />, () => scale(Math.max(0.01, k / 1.25)))}
        <button type="button" className="st-tool" title="100%" onClick={() => scale(1)}>
          {Math.round(k * 100)}%
        </button>
        {control(tr('Phóng to', 'Zoom in'), <Plus size={14} />, () => scale(Math.min(48, k * 1.25)))}
        {control(tr('Vừa khung', 'Fit'), <Maximize2 size={14} />, () => scale(null), zoom === null)}
        {control(tr('Lưới', 'Grid'), <Grid2X2 size={15} />, () => toggle(!grid), grid)}
      </div>
    </div>
  );
}

export function Geometry({ shape, choose }: { shape: Solid; choose: (kind: Solid) => void }) {
  const items = [
    ['empty', SquareDashed, tr('Trống', 'Empty')],
    ['box', Box, tr('Hộp', 'Box')],
    ['sphere', Circle, tr('Cầu', 'Sphere')],
    ['cylinder', Cylinder, tr('Trụ', 'Cylinder')],
  ] as const;
  return (
    <>
      <div className="draft-label">{tr('Hình khởi tạo', 'Starting shape')}</div>
      <div className="draft-solids">
        {items.map(([v, Icon, label]) => (
          <button key={v} className="st-tool" type="button" aria-pressed={shape === v} onClick={() => choose(v)}>
            <Icon size={18} />
            {label}
          </button>
        ))}
      </div>
    </>
  );
}

// Orthographic projection of the default one-metre primitives used by Studio.
export function SolidPreview({ shape }: { shape: Solid }) {
  const [angle, turn] = useState(0.62);
  const pointer = useRef(0);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const project = (x: number, y: number, z: number) => [
    100 + (x * c - y * s) * 84,
    120 + (x * s + y * c) * 34 - z * 76,
  ];
  const line = (a: number[], b: number[], key: string, color = 'currentColor') => (
    <line key={key} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={color} strokeWidth={0.55} />
  );
  const corners = [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0.5],
    [-0.5, 0.5],
  ];
  const sides = corners
    .map(([x, y], i) => {
      const [a, b] = corners[(i + 1) % 4];
      const depth = ((x + a) * s + (y + b) * c) / 2;
      const light = ((x + a) * c - (y + b) * s) / 2;
      return { depth, light, points: [project(x, y, 0), project(a, b, 0), project(a, b, 1), project(x, y, 1)] };
    })
    .filter((q) => q.depth > 0);
  const reset = tr('Đặt lại góc nhìn', 'Reset view');
  return (
    <div className="draft-view">
      <svg
        className="draft-solid"
        viewBox="0 0 200 175"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pointer.current = e.clientX - angle * 95;
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) turn((e.clientX - pointer.current) / 95);
        }}
      >
        <defs>
          <radialGradient id="draft-fade">
            <stop offset=".5" stopColor="white" />
            <stop offset="1" stopColor="white" stopOpacity="0" />
          </radialGradient>
          <mask id="draft-floor">
            <ellipse cx="100" cy="120" rx="100" ry="58" fill="url(#draft-fade)" />
          </mask>
          <radialGradient id="draft-ball" cx=".35" cy=".22" r=".82">
            <stop stopColor="#e9eef6" />
            <stop offset=".68" stopColor="#98a4bb" />
            <stop offset="1" stopColor="#4e576a" />
          </radialGradient>
          <linearGradient id="draft-round">
            <stop stopColor="#737f97" />
            <stop offset=".3" stopColor="#ccd5e8" />
            <stop offset="1" stopColor="#555f77" />
          </linearGradient>
        </defs>
        <g mask="url(#draft-floor)" opacity=".36">
          {Array.from({ length: 17 }, (_, i) => (i - 8) / 4).flatMap((v) => [
            line(project(v, -2, 0), project(v, 2, 0), 'x' + v, v === 0 ? '#77d5a4' : undefined),
            line(project(-2, v, 0), project(2, v, 0), 'y' + v, v === 0 ? '#ee8d91' : undefined),
          ])}
        </g>
        {shape !== 'empty' && (
          <ellipse cx="100" cy="123" rx="68" ry="22" fill="#000" opacity=".36" style={{ filter: 'blur(7px)' }} />
        )}
        {shape === 'box' && (
          <>
            {sides.map(({ points, light }, i) => (
              <polygon key={i} points={points.join(' ')} fill={'hsl(220 17% ' + (65 - light * 24) + '%)'} />
            ))}
            <polygon points={corners.map(([x, y]) => project(x, y, 1)).join(' ')} fill="#d9e1ef" />
          </>
        )}
        {shape === 'cylinder' && (
          <>
            <path d="M58 44v76a42 17 0 0 0 84 0V44Z" fill="url(#draft-round)" />
            <ellipse cx="100" cy="44" rx="42" ry="17" fill="#d9e1ef" />
          </>
        )}
        {shape === 'sphere' && <circle cx="100" cy="82" r="42" fill="url(#draft-ball)" />}
      </svg>
      <button className="draft-zoom st-tool" type="button" title={reset} aria-label={reset} onClick={() => turn(0.62)}>
        <RotateCcw size={15} />
      </button>
    </div>
  );
}

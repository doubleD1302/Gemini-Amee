import { useEffect, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { t } from '../i18n';
import type { FieldDef, Part, Src, Vec3 } from './types';

/** Số ngắn gọn: 0.30000000000000004 ⇒ 0.3. */
export const fmt = (v: number) => String(Math.round(v * 1e4) / 1e4);
let gesture = 0;
/** Mã của một lần kéo: các lệnh cùng mã chỉ tính một bước hoàn tác. */
export const nextGesture = () => `g${++gesture}`;

interface NumProps { value: number; onChange: (v: number, merge: string) => void; label?: string; min?: number; max?: number; step?: number; int?: boolean; disabled?: boolean; axis?: 'x' | 'y' | 'z'; unit?: string; title?: string }
/** Ô số: kéo ngang trên nhãn để đổi (Shift = nhanh, Alt = mịn), hoặc gõ số rồi Enter. Nhận cả phép tính như 1/3. */
export function Num({ value, onChange, label, min = -Infinity, max = Infinity, step, int, disabled, axis, unit, title }: NumProps) {
  const [text, setText] = useState<string | null>(null);
  const drag = useRef<{ x: number; v: number; g: string; last: number } | null>(null);
  const clamp = (v: number) => { const c = Math.min(max, Math.max(min, v)); return int ? Math.round(c) : Math.round(c * 1e5) / 1e5; };
  const commit = () => {
    if (text === null) return;
    const raw = text.trim().replace(',', '.');
    let v = Number(raw);
    const m = /^(-?[\d.]+)\s*([-+*/])\s*(-?[\d.]+)$/.exec(raw);
    if (m) { const a = Number(m[1]), b = Number(m[3]); v = m[2] === '+' ? a + b : m[2] === '-' ? a - b : m[2] === '*' ? a * b : a / b; }
    setText(null);
    if (raw && Number.isFinite(v) && clamp(v) !== value) onChange(clamp(v), '');
  };
  const unitStep = step || (int ? 1 : Math.max(0.001, Math.min(1, Math.abs(value) / 60 || 0.01)));
  return (
    <label className={`st-num ${axis ? `ax-${axis}` : ''} ${disabled ? 'off' : ''}`} title={title}>
      {label !== undefined && <span className="st-num-label"
        onPointerDown={e => { if (disabled || e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, v: value, g: nextGesture(), last: value }; }}
        onPointerMove={e => { const d = drag.current; if (!d) return; const v = clamp(d.v + Math.round((e.clientX - d.x) / (int ? 8 : 2)) * unitStep * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1)); if (v !== d.last) { d.last = v; onChange(v, d.g); } }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>{label}</span>}
      <input value={text ?? fmt(value)} disabled={disabled} inputMode="decimal" spellCheck={false} aria-label={title || label}
        onFocus={e => e.currentTarget.select()} onChange={e => setText(e.target.value)} onBlur={commit}
        onKeyDown={e => {
          if (e.key === 'Enter') { commit(); e.currentTarget.blur(); }
          else if (e.key === 'Escape') { setText(null); e.currentTarget.blur(); }
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setText(null); onChange(clamp(value + (e.key === 'ArrowUp' ? 1 : -1) * unitStep * (e.shiftKey ? 10 : 1)), 'keys'); }
          e.stopPropagation();
        }} />
      {unit && <span className="st-num-unit">{unit}</span>}
    </label>
  );
}

export function Vec({ value, onChange, axes = ['x', 'y', 'z'], ...rest }: { value: number[]; onChange: (v: number[], merge: string) => void; axes?: ('x' | 'y' | 'z')[]; min?: number; max?: number; step?: number; disabled?: boolean; unit?: string }) {
  return <div className="st-vec">{axes.map((a, i) => <Num key={a} axis={a} label={a.toUpperCase()} value={value[i] ?? 0} {...rest} onChange={(v, m) => onChange(value.map((x, k) => (k === i ? v : x)), m)} />)}</div>;
}

export function Slider({ value, onChange, min, max, step = (max - min) / 100, label, disabled }: { value: number; onChange: (v: number, merge: string) => void; min: number; max: number; step?: number; label: string; disabled?: boolean }) {
  const g = useRef('');
  return (
    <div className="st-slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} aria-label={label} onPointerDown={() => { g.current = nextGesture(); }} onChange={e => onChange(Number(e.target.value), g.current || 'slider')} />
      <Num value={value} min={min} max={max} onChange={onChange} disabled={disabled} title={label} />
    </div>
  );
}

export function Color({ value, onChange, disabled, label }: { value: string; onChange: (v: string, merge: string) => void; disabled?: boolean; label?: string }) {
  const [text, setText] = useState<string | null>(null), g = useRef('');
  const commit = () => { if (text === null) return; const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(text.trim()); setText(null); if (m) { const h = m[1].length === 3 ? [...m[1]].map(c => c + c).join('') : m[1]; onChange(`#${h.toLowerCase()}`, ''); } };
  return (
    <div className="st-color">
      <label style={{ background: value.slice(0, 7) }} title={label || t('Chọn màu')}><input type="color" value={value.slice(0, 7)} disabled={disabled} onPointerDown={() => { g.current = nextGesture(); }} onChange={e => onChange(e.target.value, g.current || 'color')} aria-label={label || t('Chọn màu')} /></label>
      <input className="st-text" value={text ?? value} disabled={disabled} spellCheck={false} maxLength={9} aria-label={label || t('Mã màu')} onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); e.stopPropagation(); }} />
    </div>
  );
}

/** Danh sách điểm [[x,z],…]: kéo trên hình phẳng, bấm cạnh để thêm, bấm đúp điểm để xoá. */
function Points2({ value, onChange, closed, min }: { value: [number, number][]; onChange: (v: [number, number][], merge: string) => void; closed: boolean; min: number }) {
  const ref = useRef<SVGSVGElement>(null), drag = useRef<{ i: number; g: string } | null>(null);
  const [box, setBox] = useState(() => fit(value));
  useEffect(() => { if (!drag.current) setBox(fit(value)); }, [value]);
  const at = (e: React.PointerEvent | React.MouseEvent): [number, number] => { const r = ref.current!.getBoundingClientRect(); return [Math.round((box.x + (e.clientX - r.left) / r.width * box.s) * 1e3) / 1e3, Math.round((box.y + box.s - (e.clientY - r.top) / r.height * box.s) * 1e3) / 1e3]; };
  const px = (p: [number, number]) => [(p[0] - box.x) / box.s * 200, 200 - (p[1] - box.y) / box.s * 200];
  const pts = value.map(px);
  return (
    <svg ref={ref} className="st-points" viewBox="0 0 200 200" role="img" aria-label={t('Biên dạng')}
      onPointerMove={e => { const d = drag.current; if (!d) return; const p = at(e); onChange(value.map((v, i) => (i === d.i ? (closed ? p : [Math.max(0, p[0]), p[1]]) : v)), d.g); }}
      onPointerUp={() => { drag.current = null; setBox(fit(value)); }}>
      <line x1={px([0, 0])[0]} x2={px([0, 0])[0]} y1={0} y2={200} className="ax" /><line y1={px([0, 0])[1]} y2={px([0, 0])[1]} x1={0} x2={200} className="ax" />
      {pts.map((a, i) => { const b = pts[i + 1] || (closed ? pts[0] : null); return b && <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="seg" onPointerDown={e => { e.preventDefault(); const p = at(e), next = [...value]; next.splice(i + 1, 0, p); onChange(next, ''); }} />; })}
      {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={4.5} onPointerDown={e => { e.stopPropagation(); ref.current!.setPointerCapture(e.pointerId); drag.current = { i, g: nextGesture() }; }} onDoubleClick={() => { if (value.length > min) onChange(value.filter((_, k) => k !== i), ''); }} />)}
    </svg>
  );
}
function fit(v: [number, number][]) {
  const xs = v.map(p => p[0]).concat(0), ys = v.map(p => p[1]).concat(0), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), s = Math.max(x1 - x0, y1 - y0, 0.01) * 1.25;
  return { x: (x0 + x1) / 2 - s / 2, y: (y0 + y1) / 2 - s / 2, s };
}

interface RowsProps { fields: Record<string, FieldDef>; value: Record<string, unknown>; onChange: (patch: Record<string, unknown>, merge: string) => void; disabled?: boolean; parts?: Part[]; self?: string }
/** Dựng ô nhập từ mô tả trường của máy chủ; thêm hình hay thao tác mới thì giao diện tự có. */
export function SchemaRows({ fields, value, onChange, disabled, parts = [], self }: RowsProps) {
  return <>{Object.entries(fields).filter(([, f]) => !['expect', 'blob', 'src'].includes(f.t)).map(([k, f]) => {
    const v = value[k], set = (x: unknown, m = '') => onChange({ [k]: x }, m), label = t(f.label || k);
    if (f.t === 'ids' || f.t === 'edges' || f.t === 'edge') { const n = f.t === 'edge' ? 1 : Array.isArray(v) ? v.length : 0; return n ? <div className="st-row" key={k}><span>{label}</span><em>{n}</em></div> : null; }
    if (f.t === 'cells') return <div className="st-row" key={k}><span>{label}</span><em>{t('{n} khối', { n: Array.isArray(v) ? v.length : 0 })}</em></div>;
    if (f.t === 'points2') return <div className="st-row tall" key={k}><span>{label}</span><Points2 value={(v as [number, number][]) || []} closed={k === 'shape'} min={f.min || 2} onChange={disabled ? () => {} : set} /></div>;
    if (f.t === 'points3') {
      const list = (v as Vec3[]) || [];
      return <div className="st-row tall" key={k}><span>{label}</span><div className="st-list">{list.map((p, i) => <div key={i} className="st-list-row"><Vec value={p} disabled={disabled} onChange={(x, m) => set(list.map((q, j) => (j === i ? x : q)), m)} /><button type="button" className="st-icon" disabled={disabled || list.length <= (f.min || 2)} title={t('Xoá điểm')} onClick={() => set(list.filter((_, j) => j !== i))}><Minus size={12} /></button></div>)}
        <button type="button" className="st-link" disabled={disabled} onClick={() => { const a = list[list.length - 1], b = list[list.length - 2] || a; set([...list, a.map((x, i) => x + (x - b[i] || (i === 2 ? 0.2 : 0)))]); }}><Plus size={12} /> {t('Thêm điểm')}</button></div></div>;
    }
    if (f.t === 'nums') return <div className="st-row" key={k}><span>{label}</span><input className="st-text" disabled={disabled} defaultValue={Array.isArray(v) ? v.join(', ') : ''} key={JSON.stringify(v)} placeholder={t('Đều nhau')} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={e => { const n = e.target.value.split(/[\s,;]+/).filter(Boolean).map(Number); if (n.every(Number.isFinite) && JSON.stringify(n) !== JSON.stringify(v || [])) set(n.length ? n : undefined); }} /></div>;
    return (
      <div className="st-row" key={k}>
        <span title={label}>{label}</span>
        {f.t === 'num' || f.t === 'int' ? <Num value={typeof v === 'number' ? v : typeof f.def === 'number' ? f.def : Number((value as Src).r ?? f.min ?? 0)} label="↔" int={f.t === 'int'} min={f.min} max={f.max} onChange={set} disabled={disabled} title={label} />
          : f.t === 'vec3' ? <Vec value={(v as number[]) || (f.def as number[]) || [0, 0, 0]} min={f.min} max={f.max} onChange={set} disabled={disabled} />
            : f.t === 'vec2' ? <Vec axes={['x', 'y']} value={(v as number[]) || (f.def as number[]) || [1, 1]} min={f.min} max={f.max} onChange={set} disabled={disabled} />
              : f.t === 'bool' ? <input type="checkbox" checked={v === undefined ? !!f.def : !!v} disabled={disabled} onChange={e => set(e.target.checked)} aria-label={label} />
                : f.t === 'enum' ? <select value={String(v ?? f.def)} disabled={disabled} onChange={e => set(e.target.value)} aria-label={label}>{f.of!.map(o => <option key={o} value={o}>{t(ENUM[o] || o)}</option>)}</select>
                  : f.t === 'part' ? <select value={String(v || '')} disabled={disabled} onChange={e => set(e.target.value || undefined)} aria-label={label}><option value="">{t('Hình riêng')}</option>{parts.filter(p => p.id !== self).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                    : f.t === 'color' ? <Color value={String(v || f.def)} onChange={set} disabled={disabled} label={label} />
                      : <input className="st-text" defaultValue={String(v ?? f.def ?? '')} key={String(v)} maxLength={f.max || 200} disabled={disabled} aria-label={label} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={e => { if (e.target.value !== v) set(e.target.value); }} />}
      </div>
    );
  })}</>;
}
const ENUM: Record<string, string> = { cut: 'Cắt bỏ', union: 'Hợp', intersect: 'Giao', none: 'Không mở', normal: 'Theo mặt', z: 'Z', x: 'X', y: 'Y', box: 'Chiếu hộp', smart: 'Tự động' };

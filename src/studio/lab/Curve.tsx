import { useState } from 'react';
import { cutKey, type CutKey } from '../anim';
import { EASE, type ImageDoc, type Layer } from '../types';
import type { Act } from '../useAsset';
import type { Transport } from '../useSpritePlayback';
import { tr } from './UI';
import { Num } from '../Fields';

type Axis = 'angle' | 'dx' | 'dy';
export function Curve({
  doc,
  layer,
  transport: s,
  act,
  readOnly,
}: {
  doc: ImageDoc;
  layer: Layer;
  transport: Transport;
  act: Act;
  readOnly: boolean;
}) {
  const [axis, setAxis] = useState<Axis>('angle'),
    [drag, setDrag] = useState<{ key: CutKey; min: number; max: number } | null>(null);
  const joint = layer.joint;
  if (!joint) return null;
  const disabled = readOnly || layer.locked || s.play;
  const sample = drag ? { ...joint, keys: [...joint.keys.filter((k) => k.frame !== drag.key.frame), drag.key] } : joint;
  const frames = doc.frames.slice(s.range.from, s.range.to + 1);
  const keys = frames.map((f) => cutKey(doc, sample, f.id));
  const now = keys[s.frame - s.range.from] ?? keys[0],
    values = keys.map((k) => k[axis]);
  if (!now) return null;
  const min = drag?.min ?? Math.min(-1, ...values) - 5,
    max = drag?.max ?? Math.max(1, ...values) + 5;
  const y = (v: number) => 100 - (90 * (v - min)) / (max - min);
  const starts: number[] = [];
  let ms = 0;
  for (const f of frames) {
    starts.push(ms);
    ms += f.ms;
  }
  const x = (i: number) => 10 + (580 * starts[i]) / (starts.at(-1) || 1);
  const save = (k: CutKey) =>
    void act(
      [
        {
          op: 'set_joint',
          layer: layer.id,
          joint: { ...joint, keys: [...joint.keys.filter((v) => v.frame !== k.frame), k] },
        },
      ],
      { label: 'Graph Editor' },
    );
  const limit = axis === 'angle' ? 3600 : 8192;
  return (
    <div className="st-sprite-line">
      <select style={{ width: 90 }} value={axis} onChange={(e) => setAxis(e.target.value as Axis)}>
        {['angle', 'dx', 'dy'].map((a, i) => (
          <option key={a} value={a}>
            {[tr('Góc', 'Angle'), 'X', 'Y'][i]}
          </option>
        ))}
      </select>
      <Num
        label={axis === 'angle' ? 'deg' : 'px'}
        min={-limit}
        max={limit}
        value={now[axis]}
        disabled={disabled}
        onChange={(v) => save({ ...now, [axis]: v })}
      />
      <select
        style={{ width: 120 }}
        value={now.ease || 'linear'}
        disabled={disabled}
        onChange={(e) => save({ ...now, ease: e.target.value })}
      >
        {Object.entries(EASE).map(([k, v]) => (
          <option key={k} value={k}>
            {tr(v, k)}
          </option>
        ))}
      </select>
      <svg
        viewBox="0 0 600 110"
        preserveAspectRatio="none"
        style={{ width: '100%', height: 112, touchAction: 'none', background: 'var(--bg-app)' }}
        onPointerMove={(e) => {
          if (!drag) return;
          const r = e.currentTarget.getBoundingClientRect(),
            v = min + ((100 - (110 * (e.clientY - r.top)) / r.height) * (max - min)) / 90;
          setDrag({
            ...drag,
            key: { ...drag.key, [axis]: Math.min(limit, Math.max(-limit, Math.round(v * 10) / 10)) },
          });
        }}
        onPointerCancel={() => setDrag(null)}
        onPointerUp={() => {
          if (drag) save(drag.key);
          setDrag(null);
        }}
      >
        <path d={'M0 ' + y(0) + 'H600'} stroke="var(--border-medium)" />
        <path d={'M' + x(s.frame - s.range.from) + ' 0V110'} stroke="#e9ab4f" />
        <polyline
          points={values.map((v, i) => x(i) + ',' + y(v)).join(' ')}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2"
        />
        {keys.map((k, i) => (
          <circle
            key={k.frame}
            cx={x(i)}
            cy={y(k[axis])}
            r={5}
            stroke="var(--accent)"
            fill={sample.keys.some((a) => a.frame === k.frame) ? 'var(--accent)' : 'var(--bg-surface)'}
            style={{ cursor: disabled ? 'pointer' : 'ns-resize' }}
            onPointerDown={(e) => {
              s.seek(s.range.from + i);
              if (!disabled) {
                e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId);
                setDrag({ key: k, min, max });
              }
            }}
          >
            <title>{k.frame + ' · ' + k[axis].toFixed(2)}</title>
          </circle>
        ))}
      </svg>
    </div>
  );
}

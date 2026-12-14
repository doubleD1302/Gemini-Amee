import { useEffect, useRef, useState } from 'react';
import type { ModelScene } from '../scene';
import type { Act } from '../useAsset';
import type { Part, Vec3, Op } from '../types';
import { ctx2 } from '../canvas';
import { upload } from './Rig';
import { Action, Dialog, Range, tr } from './UI';
import { random } from './terrain';

interface Props {
  scene: ModelScene;
  part: Part;
  act: Act;
  close: () => void;
}
export function Sculpt({ scene, part, act, close }: Props) {
  const [size, S] = useState(0.25),
    [force, F] = useState(0.04);
  const path = useRef<Vec3[]>([]),
    line = useRef<SVGPolylineElement>(null);
  const dab = (e: React.PointerEvent<SVGSVGElement>) => {
    if (path.current.length >= 128) return;
    const p = scene.brushPoint(part.id, e.clientX, e.clientY);
    if (!p) return;
    path.current.push(p);
    const r = e.currentTarget.getBoundingClientRect();
    line.current!.points.appendItem(new DOMPoint(e.clientX - r.left, e.clientY - r.top));
  };
  return (
    <div style={{ position: 'absolute', zIndex: 8, inset: 0 }}>
      <svg
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          touchAction: 'none',
          cursor: 'crosshair',
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          path.current = [];
          line.current!.points.clear();
          dab(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) dab(e);
        }}
        onPointerCancel={() => {
          path.current = [];
          line.current!.points.clear();
        }}
        onPointerUp={(e) => {
          if (path.current.length)
            void act(
              [
                {
                  op: 'add_mod',
                  part: part.id,
                  mod: { type: 'sculpt', path: path.current, radius: size, strength: e.shiftKey ? -force : force },
                },
              ],
              { label: 'Sculpt' },
            );
          line.current!.points.clear();
          path.current = [];
        }}
      >
        <polyline ref={line} fill="none" stroke="#87ecc5" strokeWidth={4} />
      </svg>
      <div
        className="lab-stack"
        style={{ position: 'absolute', top: 6, left: 6, background: 'var(--bg-surface)', borderRadius: 8, width: 238 }}
      >
        <b>Sculpt · {part.name}</b>
        <Range name={tr('Bán kính', 'Radius')} v={size} min={0.005} max={3} step={0.005} set={S} />
        <Range name={tr('Cường độ', 'Strength')} v={force} min={0.001} max={0.5} step={0.001} set={F} />
        <p>
          {tr(
            'Kéo để đắp, Shift để khắc. Lưới dày cho nét mịn hơn.',
            'Drag to raise, Shift to carve. Subdivide for finer strokes.',
          )}
        </p>
        <button className="st-btn" onClick={close}>
          {tr('Xong', 'Done')}
        </button>
      </div>
    </div>
  );
}

export function Surface({ scene, part, act, close }: Props) {
  const [tab, T] = useState('Material'),
    canvas = useRef<HTMLCanvasElement>(null);
  const [base, B] = useState('#298783'),
    [accent, A] = useState('#f6ce82'),
    [scale, S] = useState(8),
    [rough, R] = useState(0.45),
    [metal, M] = useState(0.1);
  const [pattern, P] = useState('Noise'),
    [mix, X] = useState('Mix'),
    [amount, F] = useState(0.85);
  const [uv, U] = useState({ u: 0, v: 0, scale: 1, angle: 0 });
  const [cloth, C] = useState({ steps: 30, pin: 0.15, wind: 4, gravity: 9.81 });
  const surface = scene.data(part.id);
  useEffect(() => {
    const c = canvas.current!,
      g = ctx2(c),
      n = c.width;
    g.clearRect(0, 0, n, n);
    if (tab === 'UV') {
      const uvAttr = surface?.geo.getAttribute('uv');
      if (!uvAttr) return;
      g.save();
      g.translate(n * (0.5 + uv.u), n * (0.5 - uv.v));
      g.rotate((-uv.angle * Math.PI) / 180);
      g.strokeStyle = '#77e2cf';
      g.beginPath();
      for (let i = 0; i < uvAttr.count; i += 3) {
        for (let k = 0; k < 3; k++) {
          const x = (uvAttr.getX(i + k) - 0.5) * n * uv.scale,
            y = (0.5 - uvAttr.getY(i + k)) * n * uv.scale;
          if (k) g.lineTo(x, y);
          else g.moveTo(x, y);
        }
        g.closePath();
      }
      g.stroke();
      g.restore();
      return;
    }
    if (tab === 'Cloth') return;
    const rng = random(51),
      pixels = g.createImageData(n, n);
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const a = rgb(base),
      b = rgb(accent);
    const field = Array.from({ length: scale * scale }, () => rng());
    const sample = (x: number, y: number) => field[(y % scale) * scale + (x % scale)];
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const u = (x * scale) / n,
          v = (y * scale) / n,
          i = Math.floor(u),
          j = Math.floor(v);
        const noise = lerp(
          lerp(sample(i, j), sample(i + 1, j), u - i),
          lerp(sample(i, j + 1), sample(i + 1, j + 1), u - i),
          v - j,
        );
        const weight =
          amount *
          (pattern === 'Checker'
            ? (i + j) % 2
            : pattern === 'Bands'
              ? 0.5 + 0.5 * Math.sin((u + noise) * Math.PI * 2)
              : noise);
        for (let k = 0; k < 3; k++)
          pixels.data[(x + y * n) * 4 + k] = lerp(
            a[k],
            mix === 'Multiply' ? (a[k] * b[k]) / 255 : mix === 'Add' ? a[k] + b[k] : b[k],
            weight,
          );
        pixels.data[(x + y * n) * 4 + 3] = 255;
      }
    g.putImageData(pixels, 0, 0);
  }, [tab, surface, uv, base, accent, scale, pattern, mix, amount]);
  const apply = async () => {
    const ops: Op[] = [],
      id = 'mat-' + crypto.randomUUID().slice(0, 10);
    const mod = (type: string, params: object) => ops.push({ op: 'add_mod', part: part.id, mod: { type, ...params } });
    if (tab === 'Cloth') mod('cloth', cloth);
    else if (tab === 'UV') {
      if (!surface?.hasUv) mod('uv', { mode: 'smart' });
      else mod('uv_transform', uv);
    } else {
      if (!surface?.hasUv) mod('uv', { mode: 'smart' });
      ops.push(
        {
          op: 'set_material',
          id,
          name: pattern + ' ' + mix,
          color: '#ffffff',
          metallic: metal,
          roughness: rough,
          texture: await upload(canvas.current!),
        },
        { op: 'set_part', part: part.id, material: id },
      );
    }
    if (await act(ops, { label: tab })) close();
  };
  return (
    <Dialog title={part.name} close={close}>
      <div className="lab-grid">
        <div className="lab-stage">
          <canvas ref={canvas} width={512} height={512} hidden={tab === 'Cloth'} />
          {tab === 'UV' && !surface?.hasUv && (
            <p style={{ position: 'absolute' }}>{tr('Trải UV trước khi chỉnh.', 'Unwrap before editing.')}</p>
          )}
          {tab === 'Cloth' && (
            <div className="lab-stack">
              <b>
                Cloth · {surface?.nv} {tr('đỉnh', 'vertices')}
              </b>
              <p>
                {tr(
                  'Cố định mép trên, mô phỏng trọng lực và gió với ràng buộc chiều dài cạnh. Ghi dáng vải tại bước đã chọn.',
                  'Pin the upper edge, solve gravity, wind and edge constraints. Bake the drape at the chosen step.',
                )}
              </p>
            </div>
          )}
        </div>
        <div className="lab-side">
          <div className="lab-row">
            {['Material', 'UV', 'Cloth'].map((t) => (
              <button className={'st-tool ' + (tab === t ? 'on' : '')} key={t} onClick={() => T(t)}>
                {t}
              </button>
            ))}
          </div>
          {tab === 'UV' ? (
            <>
              {(['u', 'v', 'scale', 'angle'] as const).map((k, i) => (
                <Range
                  key={k}
                  name={k}
                  min={[-2, -2, 0.01, -180][i]}
                  max={[2, 2, 4, 180][i]}
                  step={i === 3 ? 1 : 0.01}
                  v={uv[k]}
                  set={(v) => U({ ...uv, [k]: v })}
                />
              ))}
            </>
          ) : tab === 'Cloth' ? (
            <>
              {(['steps', 'pin', 'wind', 'gravity'] as const).map((k, i) => (
                <Range
                  key={k}
                  name={k}
                  min={[1, 0, -20, 0][i]}
                  max={[120, 1, 20, 20][i]}
                  step={i === 0 ? 1 : 0.01}
                  v={cloth[k]}
                  set={(v) => C({ ...cloth, [k]: v })}
                />
              ))}
            </>
          ) : (
            <>
              <fieldset>
                <legend>01 / Texture</legend>
                <select value={pattern} onChange={(e) => P(e.target.value)}>
                  {['Noise', 'Checker', 'Bands'].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <Range name="Scale" min={2} max={48} v={scale} set={S} />
              </fieldset>
              <fieldset>
                <legend>02 / Color</legend>
                <div className="lab-row">
                  <input type="color" value={base} onChange={(e) => B(e.target.value)} />
                  <input type="color" value={accent} onChange={(e) => A(e.target.value)} />
                </div>
                <select value={mix} onChange={(e) => X(e.target.value)}>
                  {['Mix', 'Multiply', 'Add'].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <Range name="Factor" min={0} max={1} step={0.01} v={amount} set={F} />
              </fieldset>
              <fieldset>
                <legend>03 / PBR</legend>
                <Range name="Metallic" min={0} max={1} step={0.01} v={metal} set={M} />
                <Range name="Roughness" min={0} max={1} step={0.01} v={rough} set={R} />
              </fieldset>
            </>
          )}
          <Action run={apply} disabled={!surface}>
            {tab === 'UV' && !surface?.hasUv ? 'Smart UV' : tr('Áp dụng', 'Apply')}
          </Action>
        </div>
      </div>
    </Dialog>
  );
}

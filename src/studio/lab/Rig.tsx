import { useState, useRef, useEffect, useMemo } from 'react';
import { api, type ImageDoc, type Layer, type Op } from '../types';
import { compose, make, ctx2, png, clipTo, cut, type Selection } from '../canvas';
import { cutPose, type Joint } from '../anim';
import type { Act } from '../useAsset';
import type { Transport } from '../useSpritePlayback';
import { Dialog, Range, tr, Action } from './UI';
import { clamp, warp, autoRig, spring, solveArm, type Point } from './motion';

export interface Art {
  doc: ImageDoc;
  layer: Layer;
  act: Act;
  transport: Transport;
  get: (id: string) => HTMLCanvasElement | undefined;
  close: () => void;
  selection: Selection | null;
  setLayer: (id: string) => void;
}
export async function upload(canvas: HTMLCanvasElement) {
  return (await api().putImage(await png(canvas))).blob;
}
function bounds(c: HTMLCanvasElement) {
  const w = c.width,
    h = c.height,
    data = ctx2(c).getImageData(0, 0, w, h).data;
  let x = w,
    y = h,
    r = -1,
    b = -1;
  for (let i = 3; i < data.length; i += 4)
    if (data[i] > 12) {
      const col = (i >> 2) % w,
        row = Math.floor((i >> 2) / w);
      x = Math.min(x, col);
      y = Math.min(y, row);
      r = Math.max(r, col);
      b = Math.max(b, row);
    }
  return r < 0 ? null : { x, y, w: r - x + 1, h: b - y + 1 };
}
const side = 5;
export function Rig({ doc, act, layer, transport: s, get, close, selection, setLayer }: Art) {
  const [mode, setMode] = useState('rig'),
    [target, aim] = useState<Point | null>(null),
    [flip, setFlip] = useState(false);
  const [freq, F] = useState(2),
    [damping, D] = useState(0.55),
    [wind, W] = useState(18);
  const frame = doc.frames[s.frame],
    { w, h } = doc,
    src = get(frame.cels[layer.id]),
    j = layer.joint;
  const overlay = useRef<HTMLCanvasElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    holding = useRef(-1);
  const grid = useMemo(
    () =>
      Array.from({ length: side * side }, (_, i) => ({
        x: ((i % side) * w) / (side - 1),
        y: (Math.floor(i / side) * h) / (side - 1),
      })),
    [w, h],
  );
  const [mesh, setMesh] = useState(grid);
  const boxes = useMemo(() => {
    const out = new Map<string, ReturnType<typeof bounds> & {}>();
    for (const l of doc.layers) {
      const c = get(frame.cels[l.id]);
      if (c) {
        const b = bounds(c);
        if (b) out.set(l.id, b);
      }
    }
    return out;
  }, [doc, frame, get]);
  const rect = boxes.get(layer.id);
  const [end, setEnd] = useState<Point | null>(null);
  const tip = end ?? (rect ? { x: rect.x + rect.w / 2, y: rect.y + rect.h } : { x: w / 2, y: h });
  const [pivot, pick] = useState<Joint>(
    j || { x: rect ? rect.x + rect.w / 2 : w / 2, y: rect ? rect.y + rect.h / 2 : h / 2, parent: null, keys: [] },
  );
  const descendants = new Set([layer.id]);
  for (let i = 0; i < doc.layers.length; i++)
    for (const l of doc.layers) if (l.joint?.parent && descendants.has(l.joint.parent)) descendants.add(l.id);
  const ops: Op[] =
    mode === 'joint'
      ? [{ op: 'set_joint', layer: layer.id, joint: pivot }]
      : mode === 'rig'
        ? autoRig(doc, boxes)
        : mode === 'ik' && target && j
          ? solveArm(doc, frame.id, layer, tip, target, flip ? -1 : 1)
          : mode === 'physics' && j
            ? [spring(doc, layer, s.range, freq, damping, wind)]
            : [];
  const preview = {
    ...doc,
    layers: doc.layers.map((l) => {
      const op = ops.find((o) => o.layer === l.id);
      return op ? { ...l, joint: op.joint as Joint } : l;
    }),
  };
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (mode !== 'physics') return;
    const index = s.range.from + (tick % (s.range.to - s.range.from + 1));
    const timer = setTimeout(() => setTick((t) => t + 1), doc.frames[index].ms);
    return () => clearTimeout(timer);
  }, [mode, tick, s.range, doc]);
  useEffect(() => {
    const c = canvas.current!,
      base = ctx2(c);
    base.clearRect(0, 0, w, h);
    const o = overlay.current!,
      g = ctx2(o);
    g.resetTransform();
    g.clearRect(0, 0, o.width, o.height);
    g.scale(o.width / w, o.height / h);
    g.shadowColor = '#101323';
    g.shadowBlur = 4;
    if (mode === 'mesh' && src) {
      const img = ctx2(src).getImageData(0, 0, w, h);
      img.data.set(warp(img.data, w, h, mesh, side));
      base.putImageData(img, 0, 0);
      return;
    }
    const i = mode === 'physics' ? s.range.from + (tick % (s.range.to - s.range.from + 1)) : s.frame;
    compose(base, preview, i, get);
    const poses = cutPose(preview, doc.frames[i].id);
    const point = (id: string, x: number, y: number) => {
      const p = poses.get(id)!;
      return [p.x + p.cos * x - p.sin * y, p.y + p.sin * x + p.cos * y] as const;
    };
    g.lineWidth = Math.max(w, h) * 0.005;
    for (const l of preview.layers) {
      const joint = l.joint,
        parent = preview.layers.find((p) => p.id === joint?.parent);
      if (!joint || !parent?.joint) continue;
      g.strokeStyle = l.id === layer.id ? '#ffb948' : '#6eeaffbc';
      g.beginPath();
      g.moveTo(...point(parent.id, parent.joint.x, parent.joint.y));
      g.lineTo(...point(l.id, joint.x, joint.y));
      g.stroke();
    }
    if (mode === 'ik' && j) {
      const p = point(layer.id, tip.x, tip.y);
      g.strokeStyle = '#ffb948';
      g.beginPath();
      g.moveTo(...point(layer.id, j.x, j.y));
      g.lineTo(...p);
      g.stroke();
      g.beginPath();
      g.arc(...p, w * 0.015, 0, Math.PI * 2);
      g.stroke();
      if (target) {
        g.strokeStyle = '#fff';
        g.beginPath();
        g.arc(target.x, target.y, w * 0.02, 0, Math.PI * 2);
        g.stroke();
      }
    }
    for (const l of preview.layers) {
      const pose = poses.get(l.id),
        p = l.joint;
      if (!pose || !p) continue;
      g.fillStyle = l.id === layer.id ? '#ffb948' : '#6eeaff';
      g.strokeStyle = '#11192a';
      g.beginPath();
      g.arc(
        pose.x + pose.cos * p.x - pose.sin * p.y,
        pose.y + pose.sin * p.x + pose.cos * p.y,
        Math.max(w, h) * 0.011,
        0,
        2 * Math.PI,
      );
      g.fill();
      g.stroke();
    }
  });
  const apply = async (list: Op[]) => {
    if (await act(list, { label: mode === 'ik' ? 'IK' : 'Rig & Mesh' })) close();
  };
  const split = async () => {
    if (!src || !selection) return;
    const id = 'part-' + crypto.randomUUID().slice(0, 8),
      { x, y, w: width, h: height } = selection.rect;
    const done = await act(
      [
        { op: 'add_layer', id, name: layer.name + ' · ' + (doc.layers.length + 1) },
        { op: 'set_cel', layer: layer.id, frame: frame.id, blob: await upload(cut(src, selection)) },
        { op: 'set_cel', layer: id, frame: frame.id, blob: await upload(clipTo(src, selection)) },
        {
          op: 'set_joint',
          layer: id,
          joint: { x: x + width / 2, y: y + height * 0.2, parent: j ? layer.id : null, keys: [] },
        },
      ],
      { label: 'Cutout' },
    );
    if (done) {
      setLayer(id);
      close();
    }
  };
  const handle = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: clamp(((e.clientX - r.left) * w) / r.width, 0, w),
      y: clamp(((e.clientY - r.top) * h) / r.height, 0, h),
    };
  };
  return (
    <Dialog title={'Rig & Mesh · ' + layer.name} close={close}>
      <div className="lab-grid">
        <div className="lab-stage">
          <div
            style={{
              position: 'relative',
              width: 'min(100%, ' + (64 * w) / h + 'vh)',
              aspectRatio: w + '/' + h,
              touchAction: 'none',
            }}
            onPointerDown={(e) => {
              const p = handle(e);
              e.currentTarget.setPointerCapture(e.pointerId);
              if (mode === 'ik') aim(p);
              if (mode === 'mesh')
                holding.current = mesh
                  .map((a, i) => ({ i, d: Math.hypot(a.x - p.x, a.y - p.y) }))
                  .sort((a, b) => a.d - b.d)[0].i;
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const p = handle(e),
                index = holding.current;
              if (mode === 'ik') aim(p);
              else if (index >= 0) setMesh((prev) => prev.map((a, i) => (i === index ? p : a)));
            }}
            onLostPointerCapture={() => (holding.current = -1)}
          >
            <canvas
              ref={canvas}
              width={w}
              height={h}
              className={doc.pixel ? 'px' : ''}
              style={{ width: '100%', display: 'block' }}
            />
            <canvas
              ref={overlay}
              width={Math.round((1024 * w) / Math.max(w, h))}
              height={Math.round((1024 * h) / Math.max(w, h))}
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
            />
            {mode === 'mesh' && (
              <svg
                viewBox={'0 0 ' + w + ' ' + h}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible' }}
              >
                {mesh.map((p, i) => (
                  <g key={i}>
                    {[i % side ? i - 1 : -1, i - side].map(
                      (a) =>
                        a >= 0 && (
                          <line
                            key={a}
                            x1={p.x}
                            y1={p.y}
                            x2={mesh[a].x}
                            y2={mesh[a].y}
                            stroke="#83eaff"
                            vectorEffect="non-scaling-stroke"
                          />
                        ),
                    )}
                    <circle cx={p.x} cy={p.y} r={Math.max(w, h) * 0.009} fill="#ffce60" />
                  </g>
                ))}
              </svg>
            )}
          </div>
        </div>
        <div className="lab-side">
          <div className="lab-row">
            {['rig', 'joint', 'mesh', 'ik', 'physics'].map((m, i) => (
              <button key={m} className={'st-tool ' + (m === mode ? 'on' : '')} onClick={() => setMode(m)}>
                {['Auto Rig', tr('Khớp', 'Joint'), 'Mesh', 'IK', tr('Vật lý', 'Physics')][i]}
              </button>
            ))}
          </div>
          {mode === 'rig' && (
            <>
              <p>
                {tr(
                  'Ước tính khớp từ tên và vùng có màu của mỗi lớp. Giữ xương đã có.',
                  'Estimate pivots from layer names and opaque bounds. Existing joints stay intact.',
                )}
              </p>
              <Action run={() => apply(ops)} disabled={!ops.length}>
                Auto Rig ({ops.length})
              </Action>
              <p>
                {tr(
                  'Ảnh một lớp? Dùng M hoặc Q chọn bộ phận trước, sau đó tách riêng ở khung này.',
                  'Single layer? Select a part with M or Q, then separate it in this frame.',
                )}
              </p>
              <Action run={split} disabled={!selection || !src || layer.locked}>
                {tr('Tách vùng thành lớp có khớp', 'Split into a jointed layer')}
              </Action>
            </>
          )}
          {mode === 'joint' && (
            <>
              <label>
                {tr('Xương cha', 'Parent')}{' '}
                <select value={pivot.parent || ''} onChange={(e) => pick({ ...pivot, parent: e.target.value || null })}>
                  <option value="">Root</option>
                  {doc.layers
                    .filter((l) => l.joint && !descendants.has(l.id))
                    .map((l) => (
                      <option value={l.id} key={l.id}>
                        {l.name}
                      </option>
                    ))}
                </select>
              </label>
              <Range name="Pivot X" min={0} max={w} step={0.25} v={pivot.x} set={(x) => pick({ ...pivot, x })} />
              <Range name="Pivot Y" min={0} max={h} step={0.25} v={pivot.y} set={(y) => pick({ ...pivot, y })} />
              <Action disabled={layer.locked} run={() => apply(ops)}>
                {tr('Lưu khớp', 'Save joint')}
              </Action>
            </>
          )}
          {mode === 'mesh' && (
            <>
              <p>
                {tr(
                  'Kéo các nút để biến dạng điểm ảnh của lớp tại khung hiện tại.',
                  'Drag points to warp this layer in the current frame.',
                )}
              </p>
              <button className="st-btn" onClick={() => setMesh(grid)}>
                {tr('Đặt lại', 'Reset')}
              </button>
              <Action
                disabled={!src || layer.locked}
                run={async () =>
                  apply([{ op: 'set_cel', frame: frame.id, layer: layer.id, blob: await upload(canvas.current!) }])
                }
              >
                {tr('Ghi biến dạng', 'Apply warp')}
              </Action>
              <Action
                disabled={!src || layer.locked || s.range.to === s.range.from}
                run={async () => {
                  const cmds: Op[] = [],
                    c = make(w, h),
                    g = ctx2(c);
                  for (let i = s.range.from; i <= s.range.to; i++) {
                    const f = doc.frames[i],
                      id = f.cels[layer.id];
                    if (!id) continue;
                    const original = get(id);
                    if (!original) throw Error(tr('Đợi ảnh tải xong.', 'Wait for images to load.'));
                    const t = (i - s.range.from) / (s.range.to - s.range.from);
                    const k = s.range.loop
                      ? Math.sin((Math.PI * t * (s.range.to - s.range.from)) / (s.range.to - s.range.from + 1)) ** 2
                      : t * t * (3 - 2 * t);
                    if (!k) continue;
                    const points = mesh.map((p, i) => ({
                      x: grid[i].x + (p.x - grid[i].x) * k,
                      y: grid[i].y + (p.y - grid[i].y) * k,
                    }));
                    const img = ctx2(original).getImageData(0, 0, w, h);
                    img.data.set(warp(img.data, w, h, points, side));
                    g.putImageData(img, 0, 0);
                    cmds.push({ op: 'set_cel', frame: f.id, layer: layer.id, blob: await upload(c) });
                  }
                  if (cmds.length) await apply(cmds);
                }}
              >
                {tr('Nội suy lưới cho đoạn', 'Tween mesh across clip')}
              </Action>
            </>
          )}
          {mode === 'ik' && (
            <>
              <p>
                {tr(
                  'Chọn lớp con có khớp cha. Kéo trên ảnh để đưa đầu mút dưới của lớp tới đích.',
                  'Select a joint with a parent. Drag to move the bottom tip toward a target.',
                )}
              </p>
              <Range name="Tip X" min={0} max={w} step={0.25} v={tip.x} set={(x) => setEnd({ ...tip, x })} />
              <Range name="Tip Y" min={0} max={h} step={0.25} v={tip.y} set={(y) => setEnd({ ...tip, y })} />
              {!j?.parent && (
                <button className="st-btn" onClick={() => setMode('joint')}>
                  {tr('Chọn xương cha', 'Choose parent')}
                </button>
              )}
              <label>
                <input type="checkbox" checked={flip} onChange={(e) => setFlip(e.target.checked)} />{' '}
                {tr('Đảo hướng gập', 'Flip bend')}
              </label>
              <Action disabled={!ops.length || layer.locked} run={() => apply(ops)}>
                {tr('Đặt mốc IK', 'Key IK pose')}
              </Action>
              <Action
                disabled={!ops.length || layer.locked || s.range.from === s.range.to}
                run={() =>
                  apply([{ op: 'ik_2d', layer: layer.id, tip, target, flip, from: s.range.from, to: s.range.to }])
                }
              >
                {tr('Ghim đầu mút cả đoạn', 'Pin across clip')} · {s.range.to - s.range.from + 1}
              </Action>
              <p>
                {tr(
                  'Giữ chân tại chỗ hoặc cho tay bám một điểm. Khi đích quá xa, hai xương duỗi hết chiều dài.',
                  'Plant a foot or hold a hand in place. The limb reaches as far as possible when the target is out of range.',
                )}
              </p>
            </>
          )}
          {mode === 'physics' && (
            <>
              <p>
                {tr(
                  'Mô phỏng dao động của khớp theo chuyển động lớp cha và gió. Ghi thành mốc trong đoạn đã chọn.',
                  'Simulate joint swing with parent motion and wind. Bake keys in the selected range.',
                )}
              </p>
              <Range name="Hz" min={0.5} max={8} step={0.1} v={freq} set={F} />
              <Range name={tr('Giảm chấn', 'Damping')} min={0.05} max={1} step={0.05} v={damping} set={D} />
              <Range name={tr('Gió', 'Wind')} min={0} max={90} v={wind} set={W} />
              <Action disabled={!j || layer.locked || s.range.to === s.range.from} run={() => apply(ops)}>
                {tr('Ghi chuyển động', 'Bake motion')}
              </Action>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}

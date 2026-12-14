import { useEffect, useRef, useState } from 'react';
import { random } from './terrain';
import { Flame } from 'lucide-react';
import { ctx2, make } from '../canvas';
import { api, type Op } from '../types';
import { Action, Dialog, Range, tr } from './UI';
import { frameMs } from '../sprite';
import { upload } from './Rig';

const presets = ['Fire', 'Smoke', 'Aura', 'Rain', 'Snow', 'Dust', 'Portal', 'Ripple', 'Spark'];
const colors = ['#ff742a', '#b0a7be', '#7becca', '#76bafa', '#edfaff', '#efc388', '#ad80ff', '#5cb8fd', '#ffd355'];
export interface Effect {
  kind: number;
  count: number;
  spread: number;
  size: number;
  seed: number;
  color: string;
  speed: number;
}
export function drawEffect(c: HTMLCanvasElement, opt: Effect, t: number) {
  const g = ctx2(c),
    { kind, count, spread, size, color, seed, speed } = opt,
    r = random(seed),
    tau = Math.PI * 2;
  g.clearRect(0, 0, c.width, c.height);
  g.save();
  g.scale(c.width / 256, c.height / 256);
  g.globalCompositeOperation = [0, 2, 6, 8].includes(kind) ? 'lighter' : 'source-over';
  for (let i = 0; i < (kind === 7 ? Math.min(count, 10) : count); i++) {
    const life = (t * speed + r()) % 1,
      theta = r() * tau,
      wind = (r() - 0.5) * spread,
      drift = Math.sin(theta + life * tau);
    let x = 128 + wind,
      y = 230 - life * 200,
      radius = size * (0.2 + r()) * (1 - life);
    g.globalAlpha = Math.sin(life * Math.PI) * 0.8;
    g.fillStyle = color;
    g.strokeStyle = color;
    if (kind === 0 || kind === 1) {
      x = 128 + wind * (kind === 0 ? 1 - life : 0.3 + life) + drift * 7;
      y = 214 - life * 155;
      if (kind === 1) {
        radius = size * (1 + life);
        g.globalAlpha *= 0.24;
      } else if (life < 0.2) g.fillStyle = '#ffe480';
    } else if ([2, 6, 8].includes(kind)) {
      const a = theta + life * tau,
        rad = kind === 8 ? life * 112 : 65 + wind * 0.25 + (kind === 6 ? Math.sin(life * tau) * 20 : 8 * drift);
      x = 128 + Math.cos(a) * rad;
      y = 128 + Math.sin(a) * rad * (kind === 6 ? 0.68 : 1);
      radius *= 0.38;
    } else if (kind === 7) {
      g.lineWidth = Math.max(1, size * 0.2 * (1 - life));
      g.beginPath();
      g.ellipse(128, 128, life * 120, life * 55, 0, 0, tau);
      g.stroke();
      continue;
    } else {
      x = (r() * 256 + 256 + drift * spread * 0.12) % 256;
      y = life * 256;
      if (kind === 3) {
        g.lineWidth = Math.max(0.5, size * 0.12);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x - spread * 0.08, y + size * 2);
        g.stroke();
        continue;
      }
      if (kind === 5) y = 218 - 60 * life + drift * 10;
      radius *= 0.28;
    }
    g.beginPath();
    g.arc(x, y, radius, 0, tau);
    g.fill();
  }
  g.restore();
}

export async function record(c: HTMLCanvasElement, count: number, fps: number, paint: (i: number) => void) {
  const stream = c.captureStream(fps);
  try {
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' }),
      chunks: Blob[] = [];
    const done = new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
      recorder.onerror = () => reject(new Error('WebM'));
    });
    recorder.start();
    for (let i = 0; i < count; i++) {
      paint(i);
      await new Promise((r) => setTimeout(r, 1000 / fps));
    }
    recorder.stop();
    return api().saveWebm(new Uint8Array(await (await done).arrayBuffer()));
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

export function VFX({ onOpen }: { onOpen: (id: string) => void }) {
  const [open, O] = useState(false),
    [playing, P] = useState(true),
    [at, A] = useState(0),
    [frames, N] = useState(24),
    [fps, F] = useState(24),
    [side, S] = useState(256);
  const [opt, set] = useState<Effect>({
    kind: 0,
    count: 95,
    spread: 84,
    size: 13,
    seed: 41,
    color: colors[0],
    speed: 1,
  });
  const ref = useRef<HTMLCanvasElement>(null),
    [saved, say] = useState(false);
  useEffect(() => {
    if (!open || !playing) return;
    const t = setInterval(() => A((i) => (i + 1) % frames), 1000 / fps);
    return () => clearInterval(t);
  }, [playing, fps, frames, open]);
  useEffect(() => {
    if (ref.current) drawEffect(ref.current, opt, at / frames);
  }, [open, opt, at, frames, side]);
  const name = presets[opt.kind];
  const bake = async () => {
    const c = make(side, side),
      ops: Op[] = [];
    for (let i = 0; i < frames; i++) {
      drawEffect(c, opt, i / frames);
      const id = 'f' + (i + 1),
        ms = frameMs(i, fps);
      ops.push(i ? { op: 'add_frame', id, ms } : { op: 'set_frame', frame: id, ms }, {
        op: 'set_cel',
        layer: 'lop-1',
        frame: id,
        blob: await upload(c),
      });
    }
    const s = await api().create({
      kind: 'image',
      name,
      type: 'vfx',
      style: 'painted',
      pixel: false,
      w: side,
      h: side,
    });
    await api().apply(s.id, [...ops, { op: 'set_tags', tags: [{ name, from: 0, to: frames - 1, loop: true }] }], {
      label: 'VFX',
    });
    O(false);
    onOpen(s.id);
  };
  return (
    <>
      <button className="st-tool" onClick={() => O(true)}>
        <Flame size={14} /> VFX
      </button>
      {open && (
        <Dialog title="VFX Studio" close={() => O(false)}>
          <div className="lab-grid">
            <div className="lab-stack">
              <div className="lab-stage">
                <canvas
                  width={side}
                  height={side}
                  ref={ref}
                  style={{ width: 'min(55vh,100%)', background: '#111627' }}
                />
              </div>
              <div className="lab-row">
                <button className="st-btn" onClick={() => P(!playing)}>
                  {playing ? 'Pause' : 'Play'}
                </button>
                <span>
                  {at + 1} / {frames}
                </span>
              </div>
              <input
                aria-label="Timeline"
                type="range"
                min={0}
                max={frames - 1}
                value={at}
                onChange={(e) => {
                  P(false);
                  A(+e.target.value);
                }}
              />
            </div>
            <div className="lab-side">
              <div className="lab-row">
                {presets.map((n, i) => (
                  <button
                    key={n}
                    className={'st-tool ' + (i === opt.kind ? 'on' : '')}
                    onClick={() => set({ ...opt, kind: i, color: colors[i] })}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <input
                aria-label="Color"
                type="color"
                value={opt.color}
                onChange={(e) => set({ ...opt, color: e.target.value })}
              />
              {(['count', 'spread', 'size', 'speed', 'seed'] as const).map((k, i) => (
                <Range
                  key={k}
                  name={tr(['Số hạt', 'Độ toả', 'Cỡ hạt', 'Chu kỳ', 'Hạt giống'][i], k)}
                  min={1}
                  max={[450, 230, 42, 5, 999][i]}
                  v={opt[k]}
                  set={(v) => set({ ...opt, [k]: v })}
                />
              ))}
              <Range name="FPS" min={6} max={60} v={fps} set={F} />
              <Range
                name={tr('Số khung', 'Frames')}
                min={4}
                max={96}
                v={frames}
                set={(v) => {
                  N(v);
                  A(0);
                }}
              />
              <select aria-label="Resolution" value={side} onChange={(e) => S(+e.target.value)}>
                {[64, 128, 256, 512].map((v) => (
                  <option key={v} value={v}>
                    {v} × {v}
                  </option>
                ))}
              </select>
              <Action run={bake}>{tr('Tạo sprite mới', 'Create sprite')}</Action>
              <p>
                {tr(
                  'Mở sprite vừa tạo để xuất sheet hoặc từng PNG.',
                  'Export the new sprite as a sheet or PNG sequence.',
                )}
              </p>
              <Action
                run={async () => {
                  const c = make(side, side);
                  say(await record(c, frames, fps, (i) => drawEffect(c, opt, i / frames)));
                }}
              >
                WebM
              </Action>
              {saved && <p>{tr('Đã lưu video', 'Video saved')}</p>}
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}

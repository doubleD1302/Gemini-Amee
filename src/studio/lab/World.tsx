import { Globe2 } from 'lucide-react';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { BrainContext } from '../context';
import { useConcepts } from '../Concepts';
import { BrainPicker } from '../Brain';
import { api, type WorldMap, type Op } from '../types';
import { make, ctx2 } from '../canvas';
import { Action, Dialog, Range, tr } from './UI';
import { upload } from './Rig';
import { cols, rows, random, terrain, mask, palettes, environment, daylight } from './terrain';

const size = 16,
  W = cols * size,
  H = rows * size;
const layers = ['Sky', 'Ridge', 'Forest', 'Tiles'];
const speeds = [0, 0.22, 0.5, 1];
function render(w: WorldMap, k: number) {
  const c = make(W, H),
    g = ctx2(c),
    p = palettes[w.biome],
    r = random(w.seed + 79 * k),
    sun = daylight(w.hour);
  const rect = (index: number, x: number, y: number, a: number, b: number) => {
    g.fillStyle = p[index];
    g.fillRect(x, y, a, b);
  };
  function pine(x: number, y: number, s: number, color: number) {
    rect(6, x - 2, y - 8, 4, 9);
    for (let i = 0; i < s; i++) rect(color, x - i, y - s * 2 + i * 2 - 5, 2 * i + 1, 2);
  }
  if (k === 0) {
    const a = g.createLinearGradient(0, 0, 0, H);
    a.addColorStop(0, p[0]);
    a.addColorStop(0.82, p[1]);
    g.fillStyle = a;
    g.fillRect(0, 0, W, H);
    g.fillStyle = p[1];
    g.beginPath();
    g.arc((W * (w.hour + 1)) / 25, 110 - 70 * sun, 21, 0, Math.PI * 2);
    g.fill();
  } else if (k < 3) {
    for (let x = 0; x < W; x += 4) {
      const y = Math.floor(143 + 35 * (k - 1) + 22 * Math.sin(x * 0.037) + 19 * Math.cos(x * 0.073) + r() * 6);
      rect(k + 1, x, y, 4, H - y);
      if (k === 2 && r() < 0.35) pine(x, y + 4, Math.floor(6 + r() * 14), 3);
    }
  } else
    w.cells.forEach((v, i) => {
      if (!v) return;
      const x = (i % cols) * size,
        y = Math.floor(i / cols) * size,
        m = mask(w.cells, i);
      if (v === 3) {
        pine(x + 8, y + 15, 10, 5);
        return;
      }
      const h = v === 4 ? 6 : 16,
        top = v === 4 ? y + 5 : y;
      rect(v === 2 ? 7 : 4, x, top, size, h);
      if (!(m & 1)) rect(v === 2 ? 1 : 5, x, top, 16, v === 2 ? 1 : 4);
      if (!(m & 2)) rect(6, x + 15, top, 1, h);
      if (!(m & 4)) rect(6, x, top + h - 1, 16, 1);
      if (!(m & 8)) rect(6, x, top, 1, h);
      rect(v === 2 ? 0 : 6, x + 2 + Math.floor(r() * 8), top + Math.floor(h * 0.67), 4, 1);
    });
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = 'rgba(9,17,62,' + (1 - sun) * (k === 0 ? 0.85 : 0.58) + ')';
  g.fillRect(0, 0, W, H);
  if (k === 0 && sun < 0.3) {
    g.fillStyle = '#fff5c8';
    for (let i = 0; i < 80; i++) g.fillRect(Math.floor(r() * W), Math.floor(r() * 140), 1, 1);
  }
  return c;
}
export function World({
  onOpen,
  initial,
  blender,
}: {
  onOpen: (id: string) => void;
  initial?: WorldMap;
  blender: boolean;
}) {
  const [open, O] = useState(false);
  return (
    <>
      <button className="st-tool" onClick={() => O(true)}>
        <Globe2 size={14}/> World
      </button>
      {open && <Editor initial={initial} blender={blender} close={() => O(false)} onOpen={onOpen} />}
    </>
  );
}
function Editor({
  onOpen,
  initial,
  close,
  blender,
}: {
  onOpen: (id: string) => void;
  initial?: WorldMap;
  close: () => void;
  blender: boolean;
}) {
  const [w, set] = useState<WorldMap>(() => initial || { seed: 51, hour: 12, biome: 0, cells: terrain(51) });
  const concepts = useConcepts();
  const [brush, B] = useState(1),
    [play, P] = useState(false),
    [brief, F] = useState(''),
    brain = useContext(BrainContext)!;
  const ref = useRef<HTMLCanvasElement>(null),
    art = useMemo(() => layers.map((_, i) => render(w, i)), [w]);
  useEffect(() => {
    const g = ctx2(ref.current!);
    let raf = 0;
    const draw = (t: number) => {
      art.forEach((c, i) => {
        const dx = play ? Math.floor((t * 0.05 * speeds[i]) % W) : 0;
        g.drawImage(c, -dx, 0);
        if (dx) g.drawImage(c, W - dx, 0);
      });
      if (play) raf = requestAnimationFrame(draw);
      else {
        g.fillStyle = '#ffffff33';
        for (let x = 0; x < W; x += size) g.fillRect(x, 0, 1, H);
        for (let y = 0; y < H; y += size) g.fillRect(0, y, W, 1);
      }
    };
    draw(0);
    return () => cancelAnimationFrame(raf);
  }, [art, play]);
  const paint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (play) return;
    const r = e.currentTarget.getBoundingClientRect(),
      x = Math.floor(((e.clientX - r.left) * cols) / r.width),
      y = Math.floor(((e.clientY - r.top) * rows) / r.height);
    if (x < 0 || x >= cols || y < 0 || y >= rows) return;
    const value = e.buttons & 2 ? 0 : brush;
    set((prev) => {
      const cells = prev.cells.slice();
      cells[y * cols + x] = value;
      return { ...prev, cells };
    });
  };
  const name = ['Grove', 'Dunes', 'Dream'][w.biome] + ' ' + w.seed;
  const build = async (model = false, ai = false) => {
    const ops: Op[] = model
      ? environment(w)
      : [
          { op: 'set_meta', palette: palettes[w.biome], grid: { w: size, h: size } },
          { op: 'set_world', ...w },
        ];
    if (ops.length > 400)
      throw Error(
        tr('Quá nhiều khối, hãy giảm số cây hoặc nối các ô.', 'Too many parts. Reduce trees or connect tiles.'),
      );
    if (!model)
      for (const [i, label] of layers.entries()) {
        const id = i ? 'world-' + i : 'lop-1';
        ops.push(i ? { op: 'add_layer', id, name: label } : { op: 'set_layer', layer: id, name: label }, {
          op: 'set_cel',
          layer: id,
          frame: 'f1',
          blob: await upload(art[i]),
        });
      }
    const create = {
      name,
      set: name,
      ...(model
        ? { kind: 'model' as const, type: 'terrain', style: 'lowpoly' }
        : { kind: 'image' as const, type: 'background', style: 'pixel', w: W, h: H }),
    };
    let s;
    if (ai) {
      const c = make(W, H);
      art.forEach((layer) => ctx2(c).drawImage(layer, 0, 0));
      const pick = await concepts({ target: 'chat', id: null, options: {
        create, initialOps: ops,
        text:
          brief +
          '\nDesign this 2D level in pixel art. Keep the tile grid, playable platforms, parallax layers, time of day and palette. Add scenery in separate layers.',
        images: [await upload(c)],
        mode: 'edit',
        review: true,
        auto: false,
        brain: brain.choice!,
      } });
      if (!pick) return;
      s = await api().chat(null, { pick });
    } else {
      s = await api().create(create);
      await api().apply(s.id, ops, { label: 'World' });
    }
    close();
    onOpen(s.id);
  };
  return (
    <Dialog title="World · 32 × 18" close={close}>
      <div className="lab-grid">
        <div className="lab-stack">
          <div className="lab-stage">
            <canvas
              ref={ref}
              width={W}
              height={H}
              style={{ width: '100%', imageRendering: 'pixelated', cursor: play ? 'default' : 'crosshair' }}
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                paint(e);
              }}
              onPointerMove={(e) => {
                if (e.buttons && e.currentTarget.hasPointerCapture(e.pointerId)) paint(e);
              }}
            />
          </div>
          <div className="lab-row">
            {[
              tr('Xoá', 'Erase'),
              tr('Đất', 'Ground'),
              tr('Nước', 'Water'),
              tr('Cây', 'Tree'),
              tr('Bệ', 'Platform'),
            ].map((s, i) => (
              <button
                className={'st-btn ' + (brush === i ? 'cta' : '')}
                key={i}
                onClick={() => {
                  B(i);
                  P(false);
                }}
              >
                {s}
              </button>
            ))}
          </div>
          <button className="st-btn" onClick={() => P(!play)}>
            {play ? tr('Sửa bản đồ', 'Edit map') : '▶ Parallax'}
          </button>
          <p>
            {tr(
              'Kéo để vẽ, chuột phải để xoá. Các ô nối cạnh tự động. Mỗi lần tạo sẽ lưu một asset mới trong cùng bộ.',
              'Drag to paint, right-click to erase. Tile edges connect automatically. Each build creates a new asset in the same set.',
            )}
          </p>
        </div>
        <div className="lab-side">
          <b>{name}</b>
          <select value={w.biome} onChange={(e) => set({ ...w, biome: +e.target.value })}>
            {['Grove', 'Dunes', 'Dream'].map((n, i) => (
              <option value={i} key={n}>
                {n}
              </option>
            ))}
          </select>
          <Range name={tr('Giờ', 'Hour')} v={w.hour} min={0} max={23} set={(hour) => set({ ...w, hour })} />
          <button
            className="st-btn"
            onClick={() => {
              const seed = (w.seed % 999) + 1;
              set({ ...w, seed, cells: terrain(seed) });
            }}
          >
            {tr('Tạo địa hình khác', 'Regenerate terrain')}
          </button>
          <Action run={() => build()}>2D · {tr('Tạo bản đồ', 'Create map')}</Action>
          <Action disabled={!blender} run={() => build(true)}>
            3D · {tr('Dựng cảnh', 'Build scene')}
          </Action>
          <b>AI · Pixel art</b>
          <BrainPicker brain={brain} />
          <textarea
            rows={3}
            maxLength={1500}
            value={brief}
            placeholder={tr('Mô tả cảnh…', 'Describe scenery…')}
            onChange={(e) => F(e.target.value)}
          />
          <Action disabled={!brain.choice || !!brain.problem || !brief.trim()} run={() => build(false, true)}>
            {tr('Gửi bản đồ cho AI', 'Send map to AI')}
          </Action>
        </div>
      </div>
    </Dialog>
  );
}

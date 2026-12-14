import { useEffect, useRef, useState } from 'react';
import { compose, ctx2, make } from '../canvas';
import type { Art } from './Rig';
import { Dialog, Range, tr, Action } from './UI';
import { playback } from '../sprite';

const states = ['idle', 'walk', 'run', 'jump', 'fall', 'land'] as const;
type State = (typeof states)[number];
export function Game({ doc, get, act, close }: Art) {
  const output = useRef<HTMLCanvasElement>(null);
  const [map, set] = useState(() =>
    Object.fromEntries(
      states.map((k) => [
        k,
        doc.game?.states[k] || doc.tags.find((t) => t.name.toLowerCase().startsWith(k))?.name || '',
      ]),
    ),
  );
  const [gravity, G] = useState(1350),
    [speed, S] = useState(170),
    [show, B] = useState(true),
    [jump, J] = useState(525);
  const [status, report] = useState('');
  useEffect(() => {
    const c = output.current!,
      g = ctx2(c),
      sprite = make(doc.w, doc.h),
      p = ctx2(sprite);
    const all = { name: '', from: 0, to: doc.frames.length - 1, loop: true };
    const sequences = new Map(
      states.map((k) => {
        const name = map[k] || (k === 'run' ? map.walk : k === 'fall' ? map.jump : '') || map.idle;
        const tag = doc.tags.find((t) => t.name === name) || all;
        return [k, { tag, clock: playback(doc.frames, tag, 'auto') }] as const;
      }),
    );
    const keys = new Set<string>();
    let x = 400,
      y = 381,
      vy = 0,
      face = 1,
      ground = true,
      elapsed = 0,
      state: State = 'idle',
      land = 0,
      last = performance.now(),
      raf = 0;
    let fpsTime = last,
      frames = 0,
      fps = 0,
      queued = false;
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.matches('input,select,textarea,button')) return;
      if (!['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space'].includes(e.code)) return;
      e.preventDefault();
      keys.add(e.code);
      if (e.code === 'Space' && !e.repeat) queued = true;
    };
    const up = (e: KeyboardEvent) => keys.delete(e.code),
      blur = () => {
        keys.clear();
        queued = false;
      };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', blur);
    const floors = [
      [0, 381, 800, 70],
      [54, 304, 165, 20],
      [555, 276, 182, 20],
    ];
    const scale = Math.min(118 / doc.h, 150 / doc.w);
    const tick = (now: number) => {
      const dt = Math.max(0, Math.min(0.04, (now - last) / 1000));
      last = now;
      const dir =
        Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'));
      const run = keys.has('ShiftLeft') || keys.has('ShiftRight');
      if (dir) face = dir;
      if (queued && ground) {
        vy = -jump;
        ground = false;
      }
      queued = false;
      const prev = sequences.get(state)!,
        prevFrame = doc.frames[prev.clock.at(elapsed) ?? prev.tag.to];
      const hit = prevFrame.hitbox || { x: 0, y: 0, w: doc.w, h: doc.h };
      const left = (face === 1 ? hit.x : doc.w - hit.x - hit.w) * scale - (doc.w * scale) / 2;
      x = Math.min(800 - left - hit.w * scale, Math.max(-left, x + dir * speed * (run ? 1.8 : 1) * dt));
      const old = y;
      y += (vy + (gravity * dt) / 2) * dt;
      vy += gravity * dt;
      const was = ground;
      ground = false;
      for (const [fx, fy, fw] of floors)
        if (old <= fy && y >= fy && vy >= 0 && x + left + hit.w * scale > fx && x + left < fx + fw) {
          ground = true;
          y = fy;
          vy = 0;
        }
      if (!was && ground && map.land) land = sequences.get('land')!.clock.total;
      land -= dt * 1000;
      const next: State = !ground
        ? vy < 0
          ? 'jump'
          : 'fall'
        : land > 0
          ? 'land'
          : dir
            ? run
              ? 'run'
              : 'walk'
            : 'idle';
      elapsed = next === state ? elapsed + dt * 1000 : 0;
      state = next;
      const { clock, tag } = sequences.get(state)!,
        index = clock.at(elapsed) ?? tag.to,
        f = doc.frames[index];
      const box = f.hitbox || { x: 0, y: 0, w: doc.w, h: doc.h };
      g.fillStyle = '#182039';
      g.fillRect(0, 0, 800, 450);
      for (let i = 0; i < 45; i++) {
        g.fillStyle = '#667399';
        g.fillRect((i * 149 + 800 - x * 0.1) % 800, (i * 71) % 320, 2, 2);
      }
      for (const [fx, fy, fw, fh] of floors) {
        g.fillStyle = '#2d4254';
        g.fillRect(fx, fy, fw, fh);
        g.fillStyle = '#65c8a3';
        g.fillRect(fx, fy, fw, 4);
      }
      p.clearRect(0, 0, doc.w, doc.h);
      compose(p, doc, index, get);
      g.save();
      g.translate(x, y);
      g.scale(scale * face, scale);
      g.translate(-doc.w / 2, -box.y - box.h);
      g.imageSmoothingEnabled = !doc.pixel;
      g.drawImage(sprite, 0, 0);
      if (show) {
        g.strokeStyle = '#ffce58';
        g.lineWidth = 1.5 / scale;
        g.strokeRect(box.x, box.y, box.w, box.h);
      }
      g.restore();
      frames++;
      if (now - fpsTime >= 400) {
        fps = Math.round((frames * 1000) / (now - fpsTime));
        frames = 0;
        fpsTime = now;
      }
      report([state, tag.name, index + 1, f.event, fps + ' FPS'].filter(Boolean).join(' · '));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', blur);
    };
  }, [doc, get, map, gravity, speed, show, jump]);
  return (
    <Dialog title="Game Preview" close={close}>
      <div className="lab-grid">
        <div className="lab-stack">
          <canvas
            ref={output}
            width={800}
            height={450}
            tabIndex={0}
            autoFocus
            style={{ width: '100%' }}
            onPointerDown={(e) => e.currentTarget.focus()}
          />
          <b>{status}</b>
          <p>
            {tr(
              'Bấm vào sân chơi. A/D để đi, Shift để chạy, Space để nhảy lên sàn.',
              'Click the stage. A/D to walk, Shift to run, Space to jump onto platforms.',
            )}
          </p>
          <Range name={tr('Trọng lực', 'Gravity')} v={gravity} min={850} max={2200} step={10} set={G} />
          <Range name={tr('Tốc độ', 'Speed')} v={speed} min={50} max={360} set={S} />
          <Range name={tr('Lực nhảy', 'Jump speed')} v={jump} min={180} max={650} set={J} />
          <label>
            <input type="checkbox" checked={show} onChange={(e) => B(e.target.checked)} /> Hitbox
          </label>
        </div>
        <div className="lab-side">
          <b>State Machine</b>
          {states.map((k) => (
            <label key={k}>
              {k}
              <select
                value={map[k]}
                onChange={(e) => {
                  set({ ...map, [k]: e.target.value });
                  output.current?.focus();
                }}
              >
                <option value="">{tr('Tự động', 'Auto')}</option>
                {doc.tags.map((t, i) => (
                  <option key={i}>{t.name}</option>
                ))}
              </select>
            </label>
          ))}
          <Action
            run={async () => {
              if (await act([{ op: 'set_game', states: map }], { label: 'State Machine' })) close();
            }}
          >
            {tr('Lưu trạng thái', 'Save states')}
          </Action>
        </div>
      </div>
    </Dialog>
  );
}

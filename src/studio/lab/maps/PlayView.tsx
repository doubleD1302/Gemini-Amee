import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, RotateCcw, Pause, Play, Heart, Diamond, Flag } from 'lucide-react';
import { ctx2, make } from '../../canvas';
import { tr } from '../UI';
import { unit, props, atlasCols, sideScroller, type Layout, type Prop, type Slot } from '../mapLayout';
import {
  isoBounds,
  obliqueBounds,
  isoCell,
  obliqueCell,
  isoSize,
  walkIso,
  projectPoint,
  obliquePoint,
} from '../mapProjection';
import { extract, drawMap, lightCanvas, mapSprite, objectCanvas, terrainCanvas, sampleIndex, type Skins } from './art';
import { playable } from './playMap';

type Props = {
  name: string;
  map: Layout;
  atlas: HTMLCanvasElement;
  isoTiles: HTMLCanvasElement | null;
  skins: Skins;
  back: () => void;
};
function bake(m: Layout, skins: Skins, atlas: HTMLCanvasElement, tiles: HTMLCanvasElement | null) {
  const { width: w, height: h } = !tiles
    ? { width: m.cols * unit, height: m.rows * unit }
    : m.projection === 'iso'
      ? isoBounds(m)
      : obliqueBounds(m);
  const scale = m.style === 'pixel' || w * h > 1700000 ? 1 : 2;
  const c = make(w * scale, h * scale),
    g = ctx2(c);
  const floor = terrainCanvas(m, skins, atlas, !!tiles, true, scale);
  const objects = objectCanvas(m, skins, atlas, !!tiles, scale);
  g.scale(scale, scale);
  if (tiles)
    walkIso(
      m,
      !objects,
      (id, x, y) =>
        g.drawImage(
          tiles,
          (id % atlasCols) * isoSize,
          Math.floor(id / atlasCols) * isoSize,
          isoSize,
          isoSize,
          x,
          y,
          isoSize,
          isoSize,
        ),
      () => {
        if (floor) g.drawImage(floor, 0, 0, w, h);
      },
    );
  else drawMap(g, m, atlas, !objects, skins, false, floor);

  if (objects) g.drawImage(objects, 0, 0, w, h);
  const light = lightCanvas(m, skins, !!tiles, true);
  if (light) {
    g.globalCompositeOperation = 'source-atop';
    g.drawImage(light, 0, 0, w, h);
  }
  return { image: c, w, h };
}
export function PlayView({ name, map, atlas, isoTiles, skins, back }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [round, restart] = useState(0);
  const [paused, pause] = useState(false);
  const [hud, update] = useState({ hearts: 3, count: 0, total: 0, won: false, step: 0, stops: 1 });
  const [ready, loaded] = useState(false);
  const isPaused = useRef(false);
  const returning = useRef(back);
  returning.current = back;
  const toggle = (value: boolean) => {
    isPaused.current = value;
    pause(value);
  };
  const reset = () => {
    toggle(false);
    restart((i) => i + 1);
  };
  const side = sideScroller(map.genre);
  useEffect(() => {
    const c = ref.current!,
      g = c.getContext('2d')!;
    const game = playable(map);
    const { player } = game;
    const layout = { ...map, objects: map.objects.slice() };
    for (const i of game.prizes) layout.objects[i] = 0;
    layout.objects[layout.objects.indexOf(4)] = 0;
    const { w, h, image } = bake(layout, skins, atlas, isoTiles);
    const iso = map.projection === 'iso',
      angle = map.projection === 'oblique';
    const point = (x: number, y: number) =>
      iso ? projectPoint(map, x, y) : angle ? obliquePoint(map, x, y) : [x * unit, y * unit];
    const center = (i: number) => point((i % map.cols) + 0.5, Math.floor(i / map.cols) + 0.5);
    const sources = new Map<Prop, HTMLCanvasElement>();
    for (const i of game.prizes) {
      const key = props[map.objects[i]],
        slot = key as Slot;
      if (sources.has(key)) continue;
      const art =
        skins[slot]?.image ??
        (map.style === 'storybook' || map.design?.assets.some((a) => a.role === key) ? mapSprite(map, key) : undefined);
      sources.set(key, art ?? extract(atlas, sampleIndex(slot)));
    }
    const hero = mapSprite(map, 'hero')!;
    const size = map.design?.assets.find((a) => a.role === 'hero')?.size ?? (iso ? 51 : 44);
    const keys = new Set<string>();
    let request = 0,
      time = 0,
      previous = 0,
      jump = false,
      dir = 1,
      phase = 0,
      last = '',
      zoom = 1,
      ox = 0,
      oy = 0;
    let [cx, cy] = point(player.x, player.z);
    const resize = () => {
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      c.width = Math.max(1, Math.round(c.clientWidth * dpr));
      c.height = Math.max(1, Math.round(c.clientHeight * dpr));
    };
    const observer = new ResizeObserver(resize);
    observer.observe(c);
    resize();
    const press = (e: KeyboardEvent) => {
      if (
        ![
          'KeyW',
          'KeyA',
          'KeyS',
          'KeyD',
          'ArrowUp',
          'ArrowDown',
          'ArrowRight',
          'ArrowLeft',
          'Space',
          'Escape',
          'KeyP',
          'KeyR',
        ].includes(e.code)
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      if (e.type === 'keyup') {
        keys.delete(e.code);
        return;
      }
      if (e.repeat) return;
      if (e.code === 'Escape') {
        returning.current();
        return;
      }
      if (e.code === 'KeyP') {
        toggle(!isPaused.current);
        return;
      }
      if (e.code === 'KeyR') {
        reset();
        return;
      }
      if (side && ['Space', 'KeyW', 'ArrowUp'].includes(e.code)) jump = true;
      keys.add(e.code);
    };
    const blur = () => {
      keys.clear();
      jump = false;
      toggle(true);
    };
    const click = (e: PointerEvent) => {
      c.focus();
      if (isPaused.current) return;
      const x = ((e.offsetX * c.width) / c.clientWidth - ox) / zoom,
        y = ((e.offsetY * c.height) / c.clientHeight - oy) / zoom;
      if (side) {
        jump = true;
        return;
      }
      if (x < 0 || x >= w || y < 0 || y >= h) return;
      game.route(
        iso
          ? isoCell(map, x, y)
          : angle
            ? obliqueCell(map, x, y)
            : Math.floor(y / unit) * map.cols + Math.floor(x / unit),
      );
    };
    const held = (a: string, b: string) => Number(keys.has(a) || keys.has(b));
    const frame = (now: number) => {
      if (isPaused.current && previous) {
        previous = now;
        request = requestAnimationFrame(frame);
        return;
      }
      let dt = previous ? Math.min(0.08, (now - previous) / 1000) : 0;
      previous = now;
      if (isPaused.current) dt = 0;
      time += dt;
      const x = player.x,
        y = player.z;
      for (let remaining = dt; remaining > 0; remaining -= 1 / 90) {
        game.tick(
          Math.min(remaining, 1 / 90),
          held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft'),
          held('KeyS', 'ArrowDown') - held('KeyW', 'ArrowUp'),
          jump,
        );
        jump = false;
      }
      const [u, v] = point(player.x, player.z);
      const delta = u - point(x, y)[0];
      if (Math.abs(delta) > 0.01) dir = Math.sign(delta);
      const distance = Math.hypot(player.x - x, player.z - y);
      phase += distance * 4;
      const { hearts, won, immune, goal, step, total } = game.status();
      const state = [hearts, won, game.taken.size, step].join('/');
      if (last !== state) {
        last = state;
        update({ hearts, won, count: game.taken.size, step, total: game.prizes.length, stops: total });
        c.dataset.cell = String(Math.floor(player.z) * map.cols + Math.floor(player.x));
      }
      if (distance) c.dataset.cell = String(Math.floor(player.z) * map.cols + Math.floor(player.x));
      const W = c.width,
        H = c.height;
      zoom = Math.max(Math.min(W / (unit * (iso ? 24 : 20)), H / (unit * (iso ? 13 : 11))), Math.min(W / w, H / h));
      const follow = 1 - Math.exp(-dt * 11);
      cx += (u - cx) * follow;
      cy += (v - cy) * follow;
      const offset = (view: number, world: number, focus: number) =>
        world * zoom <= view
          ? (view - world * zoom) / 2
          : Math.min(0, Math.max(view - world * zoom, view / 2 - focus * zoom));
      ox = offset(W, w, cx);
      oy = offset(H, h, cy);
      g.resetTransform();
      g.clearRect(0, 0, W, H);
      g.setTransform(zoom, 0, 0, zoom, ox, oy);
      g.imageSmoothingEnabled = map.style !== 'pixel';
      g.imageSmoothingQuality = 'high';
      g.drawImage(image, 0, 0, w, h);
      for (const i of game.prizes) {
        if (game.taken.has(i)) continue;
        const [a, b] = center(i),
          key = props[map.objects[i]];
        const dim = map.design?.assets.find((asset) => asset.role === key)?.size ?? (key === 'coin' ? 16 : 25);
        const rise = 2 * Math.sin(time * 3 + i);
        g.drawImage(sources.get(key)!, a - dim / 2, b - dim + 6 + rise, dim, dim);
      }
      const [gx, gy] = center(goal);
      const ring = (x: number, y: number, rx: number, ry: number, color: string) => {
        g.beginPath();
        g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
        g.strokeStyle = color;
        g.lineWidth = 1.25;
        g.stroke();
      };
      ring(gx, gy, 17 + 2 * Math.sin(time * 3), 7, '#ffeb96');
      g.save();
      g.translate(u, v);
      g.fillStyle = '#0f202d80';
      g.beginPath();
      g.ellipse(0, 3, size * 0.31, size * 0.1, 0, 0, Math.PI * 2);
      g.fill();
      ring(0, 3, size * 0.37, size * 0.13, '#cbff73');
      if (immune) g.globalAlpha = 0.68 + 0.3 * Math.cos(time * 25);
      g.scale(dir, 1);
      g.drawImage(
        hero,
        -size / 2,
        6 - size - (distance ? Math.abs(Math.sin(phase)) * 3 : Math.sin(time * 2) * 0.8),
        size,
        size,
      );
      g.restore();
      const pad = 22;
      const ax = Math.min((W - ox) / zoom - pad, Math.max(-ox / zoom + pad, gx));
      const ay = Math.min((H - oy) / zoom - pad, Math.max(-oy / zoom + pad, gy - 34));
      g.save();
      g.translate(ax, ay + Math.sin(time * 3) * 1.5);
      g.rotate(Math.atan2(gy - ay, gx - ax));
      g.fillStyle = '#ffec91';
      g.strokeStyle = '#674527';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(7, 0);
      g.lineTo(-4, -5);
      g.lineTo(-2, 0);
      g.lineTo(-4, 5);
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
      // Keep the overview in the same projection as the playable world.
      if (W / zoom > 330) {
        const mini = 72 / w,
          mh = h * mini;
        g.save();
        g.translate((W - ox) / zoom - 84, (H - oy) / zoom - mh - 11);
        g.fillStyle = '#0b1423c9';
        g.beginPath();
        g.roundRect(-4, -4, 80, mh + 8, 4);
        g.fill();
        g.drawImage(image, 0, 0, 72, mh);
        for (const [a, b, color] of [
          [gx, gy, '#ffdb60'],
          [u, v, '#fff'],
        ] as const) {
          g.beginPath();
          g.arc(a * mini, b * mini, 2, 0, 2 * Math.PI);
          g.fillStyle = color;
          g.fill();
          g.strokeStyle = '#182031';
          g.stroke();
        }
        g.restore();
      }
      if (!won && hearts > 0) request = requestAnimationFrame(frame);
    };
    window.addEventListener('keydown', press, true);
    window.addEventListener('keyup', press, true);
    c.addEventListener('pointerdown', click);
    window.addEventListener('blur', blur);
    c.focus();
    loaded(true);
    frame(performance.now());
    return () => {
      cancelAnimationFrame(request);
      observer.disconnect();
      window.removeEventListener('keydown', press, true);
      window.removeEventListener('keyup', press, true);
      window.removeEventListener('blur', blur);
      c.removeEventListener('pointerdown', click);
    };
  }, [map, atlas, isoTiles, skins, round, side]);
  const done = hud.won || !hud.hearts;
  return (
    <div className="ms-game">
      <header>
        <button className="st-btn" onClick={back}>
          <ArrowLeft size={16} />
          {tr('Về chỉnh sửa', 'Back to editor')}
        </button>
        <b>{name}</b>
        <span>
          <Heart size={17} fill="#fc7081" color="#fc7081" />
          {hud.hearts}
        </span>
        <span>
          <Diamond size={16} color="#64e9f9" />
          {hud.count} / {hud.total}
        </span>
        <span>
          <Flag size={16} color="#ffe678" />
          {Math.min(hud.stops, hud.step + 1)} / {hud.stops}
        </span>
        <button
          className="st-tool"
          disabled={done}
          aria-label={tr('Tạm dừng', 'Pause')}
          onClick={() => toggle(!paused)}
        >
          {paused ? <Play size={16} /> : <Pause size={16} />}
        </button>
        <button className="st-tool" aria-label={tr('Chơi lại', 'Restart')} onClick={reset}>
          <RotateCcw size={16} />
        </button>
      </header>
      <div className="ms-screen">
        <canvas ref={ref} tabIndex={0} aria-label={tr('Chơi bản đồ', 'Play map')} />
        {(!ready || paused || done) && (
          <div className="ms-finish">
            <strong>
              {!ready
                ? tr('Đang dựng cảnh…', 'Loading scene…')
                : hud.won
                  ? tr('Đã đến đích!', 'Level complete!')
                  : !hud.hearts
                    ? tr('Hết lượt', 'Game over')
                    : tr('Tạm dừng', 'Paused')}
            </strong>
            {ready && (
              <button className="st-btn cta" onClick={done ? reset : () => toggle(false)}>
                {done ? tr('Thử lại', 'Try again') : tr('Tiếp tục', 'Resume')}
              </button>
            )}
          </div>
        )}
      </div>
      <footer>
        {side
          ? tr('A / D di chuyển · Space nhảy', 'A / D to move · Space to jump')
          : tr('WASD, phím mũi tên hoặc nhấp để di chuyển', 'WASD, arrows or click to walk')}{' '}
        ·{' '}
        {tr(
          'Theo chỉ dẫn vàng đến đích · P tạm dừng · Esc về chỉnh sửa',
          'Follow gold to the goal · P pause · Esc edit',
        )}
      </footer>
    </div>
  );
}

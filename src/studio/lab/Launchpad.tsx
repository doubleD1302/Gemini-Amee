import { memo, useLayoutEffect, useRef } from 'react';
import { ArrowUpRight, Layers3 } from 'lucide-react';
import { kinds, recipes, type Kind } from './gameplay';
import { preview } from './GameKit';
import { tr } from './UI';

// Fixed resolution keeps the skyline pixel-aligned and inexpensive on high-DPI displays.
function landscape(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  let seed = 815;
  const rand = (n: number) => Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * n);
  function rect(x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }
  const sky = ctx.createLinearGradient(0, 0, 0, 65);
  ['#292663', '#6150a6', '#c580c1', '#ffa280', '#ffcf8f'].forEach((c, i) => sky.addColorStop(i / 4, c));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 480, 80);
  for (let i = 0; i < 138; i++) {
    const x = rand(480),
      y = rand(43);
    if (i % 15 === 0) {
      rect(x - 1, y, 3, 1, '#ffeaca80');
      rect(x, y - 1, 1, 3, '#ffeaca80');
    }
    rect(x, y, 1, 1, i % 3 ? '#fff4d7' : '#ffbed7aa');
  }
  for (let i = 0; i < 28; i++) rect(272 - i, 6 + i / 2, 2, 1, '#ffe8e0' + (255 - i * 9).toString(16).padStart(2, '0'));
  const sun = 345;
  for (let j = -17; j <= 17; j++) {
    const w = Math.round(Math.sqrt(294 - j * j));
    rect(sun - w, 32 + j, w * 2, 1, j < 4 ? '#fffada' : '#ffe5a9');
  }
  for (let i = 0; i < 26; i++) {
    const x = rand(480),
      y = 18 + rand(34);
    for (let k = 0; k < 5; k++)
      rect(x + rand(31), y - rand(4), 6 + rand(27), 1 + rand(2), y > 33 ? '#ffbd9d' : '#f39ad39c');
    rect(x - 3, y + 2, 33, 1, '#ffdfaeaa');
  }
  function pine(x: number, y: number, h: number, c: string) {
    rect(x, y - h, 1, h, c);
    for (let j = 2; j < h - 1; j++) {
      const d = Math.floor(((j % 4) + j * 0.66) * 0.32);
      rect(x - d, y - h + j, d * 2 + 1, 1, c);
    }
  }
  for (let layer = 0; layer < 3; layer++) {
    const c = ['#a468ab', '#73549c', '#493e80'][layer];
    let offset = 0;
    for (let x = 0; x < 480; x++) {
      offset = Math.max(-3, Math.min(3, offset + rand(3) - 1));
      const y = 42 + layer * 9 + offset + 6 * Math.sin(x * 0.066 + layer) + 6 * Math.cos(x * 0.042 + 1.5);
      rect(x, y, 1, 80, c);
      if (layer === 2 && rand(3) === 0) pine(x, y + 2, 5 + rand(9), c);
    }
  }
  // Castle, tiled roofs and pennants.
  function tower(x: number, y: number, w: number, h: number, flag = false) {
    rect(x - w, y, 2 * w + 1, 56 - y, '#342e68');
    rect(x - w, y, 2, 56 - y, '#a76694');
    rect(x - w - 1, y + 1, 2 * w + 3, 2, '#242654');
    for (let j = 0; j < h; j++) {
      const d = Math.floor(((w + 2) * j) / h);
      rect(x - d, y - h + j, d * 2 + 1, 1, '#392960');
      rect(x - d, y - h + j, 1, 1, '#f08385');
    }
    if (flag) {
      rect(x, y - h - 6, 1, 7, '#38265b');
      rect(x + 1, y - h - 6, 5, 3, '#fc5568');
      rect(x + 5, y - h - 5, 4, 2, '#ff9a72');
    }
    for (let j = y + 4; j < 52; j += 5) rect(x - 1, j, 2, 3, '#ffda88');
  }
  tower(374, 34, 6, 13, true);
  tower(385, 39, 4, 11);
  tower(366, 41, 3, 9);
  tower(378, 44, 5, 7);
  for (let x = 0; x < 480; x++) {
    const y = Math.round(52 + Math.max(0, Math.abs(x - 375) - 16) * 0.8 + rand(3));
    if (y < 76) rect(x, y, 1, 80, '#322c63');
  }
  rect(0, 64, 480, 16, '#9579cd');
  for (let i = 0; i < 170; i++) rect(rand(480), 64 + rand(16), rand(13) + 1, 1, i % 2 ? '#eda4be' : '#725daf');
  for (let i = 0; i < 20; i++) rect(sun - 14 + rand(22), 64 + rand(16), rand(13) + 1, 1, '#ffd295');
  for (const [left, right] of [
    [0, 317],
    [398, 480],
  ]) {
    for (let x = left; x < right; x++) {
      const y = 76 - Math.min(14, (left ? x - left : right - x) * 0.39) + rand(3);
      rect(x, y, 1, 80, '#181938');
      if (rand(6) === 0) pine(x, y + 1, rand(24) + 7, '#19193b');
    }
  }
  for (const x of [214, 228, 460, 471]) pine(x, 73, rand(20) + 40, '#13152e');
  for (let i = 0; i < 68; i++) rect((i % 2 ? 408 : 227) + rand(66), 69 + rand(11), 1, 1, i % 3 ? '#ff9866' : '#fbda7d');
}

const Vista = memo(function Vista() {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => landscape(ref.current!), []);
  return <canvas aria-hidden ref={ref} width={480} height={80} />;
});

export function Launchpad({ start }: { start: (kind: Kind) => void }) {
  return (
    <section className="st-launch">
      <div className="st-vista">
        <Vista />
        <div>
          <span>
            <Layers3 size={15} /> GAME KIT
          </span>
          <h1>Amee Studio</h1>
          <p>{tr('Chọn mẫu để bắt đầu tạo game', 'Choose a template to start creating')}</p>
        </div>
      </div>
      <div className="st-templates">
        {kinds.map((k) => (
          <button
            type="button"
            key={k}
            onClick={() => start(k)}
            aria-label={tr('Tạo ', 'Create ') + tr(...recipes[k].title)}
          >
            <img alt="" src={preview(k)} />
            {tr(...recipes[k].title)}
            <ArrowUpRight size={14} />
          </button>
        ))}
      </div>
    </section>
  );
}

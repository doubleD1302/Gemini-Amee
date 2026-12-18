import { useEffect, useRef } from 'react';
import { AmeeLogo } from '../components/AmeeLogo';
import { quietSpectrum, type Spectrum } from './audio';
import { createField, type MusicLevel } from './field';
import './music.css';

// One frame per window. Audio updates repaint only the visible canvases, never the chat tree.
const idle = quietSpectrum();
const paints = new Set<() => void>();
let sound = idle;
export function paintMusic(frame: Spectrum = idle) {
  sound = frame;
  for (const paint of paints) paint();
}

type Ctx = CanvasRenderingContext2D;
const tau = Math.PI * 2;

function ink(ctx: Ctx, w: number) {
  const color = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
  color.addColorStop(0, '#95ee7100');
  color.addColorStop(.22, '#c8f169');
  color.addColorStop(.5, '#cdffab');
  color.addColorStop(.78, '#57e8d4');
  color.addColorStop(1, '#55d8dd00');
  return color;
}

function drawWave(ctx: Ctx, w: number, h: number, s: Spectrum) {
  const { bass, mid, high, phase, bands } = s;
  const max = document.documentElement.dataset.music === 'max' && !s.reduced && s.visibility > 0;
  const r = Math.min(h * .236, w * .092);
  const amp = h * (.16 + bass * .08 + (max ? .065 * s.pulse : 0));
  const color = ink(ctx, w);
  if (max) {
    color.addColorStop(.1, '#b8fe7566');
    color.addColorStop(.66, '#72e9fe');
    color.addColorStop(.82, '#979efe');
    color.addColorStop(.92, '#cd8afd80');
  }
  const halo = ctx.createRadialGradient(0, 0, r, 0, 0, h * .84);
  halo.addColorStop(0, '#bafa7a');
  halo.addColorStop(1, '#5cfbb300');
  ctx.save();
  ctx.scale(Math.min(2.4, w / (h * 1.7)), .58);
  ctx.globalAlpha = .075 + bass * .08;
  ctx.fillStyle = halo;
  ctx.fillRect(-w, -h, 2 * w, 2 * h);
  ctx.restore();

  // Two intersecting ribbons. Depth shifts the phase, so the strands fan out at the crests.
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineWidth = .85;
  const steps = Math.ceil(w / 4);
  for (let i = 0; i < 32; i++) {
    const depth = (i % 16) / 15;
    const back = i >= 16;
    ctx.globalAlpha = (back ? .15 : .33) + (1 - depth) ** 5 * .27;
    ctx.beginPath();
    for (let j = 0; j <= steps; j++) {
      const t = j / steps - .5;
      const x = w * t;
      const u = t * tau;
      const a = u * 2.25 + depth * 1.7 + phase;
      const wave = back ? Math.cos(a * .83 - depth * 3 - .6) : Math.sin(a + .62);
      const fold = Math.sin(u * 4.3 - depth * 1.9 - .5 * phase);
      const band = Math.abs(t) * 2 * (bands.length - 1);
      const k = Math.min(Math.floor(band), bands.length - 2);
      const level = bands[k] + (bands[k + 1] - bands[k]) * (band - k);
      const y = amp * (wave + fold * (.38 + mid * .27) + (depth - .5) * .72) *
        (1 - 1.7 * t * t) * (back ? .79 : 1) + level * 5 * Math.sin(13 * u + phase);
      ctx.lineTo(x, y);
      if (!back && i % 3 === 0 && j % 2 === 0) ctx.fillRect(x, y + 5 + depth * 18, 1.1, 1.1);
    }
    ctx.stroke();
  }
  // Deterministic specks keep the image still when playback pauses.
  for (let i = 1; i <= 150; i++) {
    const x = Math.sin(i * 41.3) * w * .47;
    const y = Math.sin(i * 3.83 + phase * .2) * h * (.18 + (i % 7) * .04);
    ctx.globalAlpha = .22 + (i % 5) * .12 + high * .24;
    const d = (i % 8 ? 1 : 2) + high;
    ctx.fillRect(x, y, d, d);
  }

  // Mirrored spectrum around the Amee mark, bass at the bottom.
  ctx.globalAlpha = 1;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  const rays = bands.length * 2;
  for (let i = 0; i < rays; i++) {
    const a = i / rays * tau;
    const scale = 1.22 + (i % 4 === 0 ? .08 : 0) + bands[Math.min(i, rays - i - 1)] * .6;
    const x = r * Math.sin(a), y = r * Math.cos(a);
    ctx.moveTo(x * 1.16, y * 1.16);
    ctx.lineTo(x * scale, y * scale);
  }
  ctx.stroke();
  if (max) {
    // Tilted ellipses share the logo's centre. Vary angular speed with the
    // spectrum and trail each satellite along its actual orbit.
    for (let j = 0; j < 3; j++) {
      ctx.save();
      ctx.rotate(Math.sin(phase * .24 + j * 2) * .4);
      const rx = r * (1.72 + j * .42 + s.pulse * .26), ry = r * (1.08 + j * .18);
      const a = phase * (.52 + j * .13) + j * 2;
      ctx.strokeStyle = ctx.fillStyle = ['#cdff80', '#6dfbed', '#bcabff'][j];
      ctx.globalAlpha = .23 * s.visibility;
      ctx.lineWidth = .8;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, tau);
      ctx.stroke();
      for (let i = 0; i < 16; i++) {
        ctx.globalAlpha = s.visibility * (1 - i / 16) ** 2;
        ctx.beginPath();
        ctx.arc(Math.cos(a - i * .036) * rx, Math.sin(a - i * .036) * ry, i ? 1 : 1.9 + high * 1.6, 0, tau);
        ctx.fill();
      }
      ctx.restore();
    }
  }
  const disc = ctx.createLinearGradient(-r, -r, r, r);
  disc.addColorStop(0, '#38422a');
  disc.addColorStop(.55, '#141a16');
  disc.addColorStop(1, '#172e29');
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(0, 0, r * (1 + bass * .08), 0, tau);
  ctx.fill();
  ctx.stroke();
}

function drawStrip(ctx: Ctx, w: number, h: number, { bands, visibility }: Spectrum) {
  if (!visibility) return;
  ctx.globalAlpha = visibility;
  ctx.fillStyle = ink(ctx, w);
  const n = Math.min(96, Math.floor(w / 8));
  for (let i = 0; i < n; i++) {
    const x = i * w / (2 * n);
    const level = bands[Math.floor(i * bands.length / n)];
    const height = 1 + level * (h - 1);
    ctx.fillRect(x, h / 2 - height, 2, height);
    ctx.fillRect(-x - 2, h / 2 - height, 2, height);
  }
}

function drawMeter(ctx: Ctx, w: number, h: number, { bands, bass, mid, high }: Spectrum) {
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#c8f169';
  ctx.beginPath();
  const levels = [bass, Math.max(bands[12], mid * .65), mid, Math.max(bands[31], high * .65), high];
  for (let i = -2; i <= 2; i++) {
    const x = i * w / 5;
    const a = bass || mid || high
      ? .08 + levels[i + 2] * .4
      : [.12, .32, .19, .4, .15][i + 2];
    ctx.moveTo(x, -a * h);
    ctx.lineTo(x, a * h);
  }
  ctx.stroke();
}

const painters = { wave: drawWave, strip: drawStrip, meter: drawMeter };
export function MusicField({ level }: { level: MusicLevel }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let draw: ReturnType<typeof createField> | undefined;
    const paint = () => {
      if (document.hidden) return;
      canvas.style.opacity = String(sound.visibility * (sound.reduced ? .52 : 1));
      draw?.(sound);
    };
    const size = new ResizeObserver(([{ contentRect: { width, height } }]) => {
      if (!width || !height) return;
      const pixels = level === 'low' ? 780000 : 2100000;
      const scale = Math.min(devicePixelRatio, 1.5, Math.sqrt(pixels / (width * height)));
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
      draw = createField(ctx, width, height, level);
      paint();
    });
    size.observe(canvas);
    paints.add(paint);
    return () => { size.disconnect(); paints.delete(paint); };
  }, [level]);
  return <canvas aria-hidden="true" className="music-field" data-level={level} ref={ref} />;
}

export function MusicCanvas({ kind }: { kind: keyof typeof painters }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let w = 0, h = 0;
    const paint = () => {
      if (!w || !h) return;
      ctx.clearRect(-w / 2, -h / 2, w, h);
      painters[kind](ctx, w, h, sound);
    };
    const size = new ResizeObserver(([{ contentRect }]) => {
      w = contentRect.width;
      h = contentRect.height;
      if (!w || !h) return;
      const dpi = Math.min(devicePixelRatio, 2);
      canvas.width = Math.round(w * dpi);
      canvas.height = Math.round(h * dpi);
      ctx.setTransform(dpi, 0, 0, dpi, canvas.width / 2, canvas.height / 2);
      paint();
    });
    const visible = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { paints.add(paint); paint(); }
      else paints.delete(paint);
    });
    size.observe(canvas);
    visible.observe(canvas);
    return () => { size.disconnect(); visible.disconnect(); paints.delete(paint); };
  }, [kind]);
  return <canvas aria-hidden="true" className={'music-' + kind} ref={ref} />;
}

export function MusicArt() {
  return <div className="music-art" aria-hidden="true">
    <MusicCanvas kind="wave" />
    <AmeeLogo className="music-mark" size={56} />
  </div>;
}

export function MusicRim() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const rim = ref.current!;
    const paint = () => {
      const energy = sound.bass * .7 + sound.mid * .2 + sound.high * .1;
      rim.style.opacity = String(sound.visibility * (.08 + .92 * energy));
    };
    paints.add(paint);
    paint();
    return () => { paints.delete(paint); };
  }, []);
  return <span aria-hidden="true" ref={ref} className="music-rim" />;
}

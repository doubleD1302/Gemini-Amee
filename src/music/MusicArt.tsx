import { useEffect, useLayoutEffect, useRef } from 'react';
import { ambient, quietSpectrum, type Spectrum } from './audio';
import { gradient, themes, type MusicLevel, type Theme } from './art';
import { drawScene } from './scenes';
import { createPainter } from './field';
import './music.css';

// Update visible canvases without re-rendering the chat tree.
const idle = quietSpectrum();
const paints = new Set<() => void>();
let sound = idle;
let style = { theme: 'aurora' as Theme, level: 'high' as MusicLevel, intensity: 1, expanded: false };
export function paintMusic(frame: Spectrum = idle) {
  sound = frame;
  for (const paint of paints) paint();
}

export function configureMusic(theme: Theme, level: MusicLevel, intensity: number, expanded: boolean) {
  style = { theme, level, intensity, expanded };
  paintMusic(sound);
}

type Ctx = CanvasRenderingContext2D;
function drawStrip(ctx: Ctx, w: number, h: number, { bands, visibility, pulse }: Spectrum) {
  if (!visibility) return;
  ctx.globalAlpha = visibility;
  ctx.fillStyle = gradient(ctx, w, themes[style.theme].colors);
  const n = Math.min(64, Math.floor(w / 9));
  for (let i = 0; i < n; i++) {
    const x = i * w / (2 * n);
    const level = bands[Math.floor(i * bands.length / n)];
    const height = 1 + Math.min(1, level*.78 + pulse*(1-i/n)*.82) * (h - 1);
    ctx.fillRect(w / 2 + x, h - height, 2, height);
    ctx.fillRect(w / 2 - x - 2, h - height, 2, height);
  }
}

function drawMeter(ctx: Ctx, w: number, h: number, { bands, bass, mid, high, pulse }: Spectrum) {
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.strokeStyle = themes[style.theme].colors[0];
  ctx.beginPath();
  const levels = [bass, Math.max(bands[12], mid * .65), mid, Math.max(bands[31], high * .65), high];
  for (let i = -2; i <= 2; i++) {
    const x = i * w / 5;
    const a = bass || mid || high
      ? .08 + Math.min(.37, levels[i + 2] * .25 + pulse * (.32-.12*Math.abs(i)))
      : [.12, .32, .19, .4, .15][i + 2];
    ctx.moveTo(w/2 + x, h/2 - a * h);
    ctx.lineTo(w/2 + x, h/2 + a * h);
  }
  ctx.stroke();
}


type Kind = 'meter' | 'strip' | 'wave' | 'field';

export function MusicCanvas({ kind, preview = false, level, theme }: { kind: Kind; preview?: boolean; level?: MusicLevel; theme?: Theme }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const previewControl = useRef<(active: boolean) => void>(null);
  useLayoutEffect(() => {
    const canvas = ref.current!;
    const isScene = kind === 'field' || kind === 'wave';
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const scene = isScene ? createPainter(ctx, kind === 'field') : undefined;
    const inPanel = !!canvas.closest('.music-preview');
    let w = 0, h = 0, dpi = 1;
    let demo: AbortController | undefined;
    let target = 0, pan = 0;
    const move = (event: PointerEvent) => { target = 2*event.clientX/innerWidth - 1; };
    const center = () => { target = 0; };
    let sample = idle, visible = false, previewing = false;
    const paint = () => {
      if (!visible || !w || !h || document.hidden || (style.expanded && !inPanel)) return;
      const s = previewing ? sample : sound;
      const { level, theme } = style;
      if (scene) {
        pan = s.reduced || !s.visibility ? 0 : pan + (target-pan)*.067;
        scene(w, h, level, theme, s, pan);
        if (kind === 'field') {
          const opacity = (level === 'low' ? .52 : level === 'high' ? .82 : 1)
            * (s.reduced ? .52 : 1) * Math.min(1, .22 + .78*style.intensity);
          const alpha = String(opacity * s.visibility);
          if (canvas.style.opacity !== alpha) canvas.style.opacity = alpha;
        }
      } else {
        ctx.clearRect(0, 0, w, h);
        if (kind === 'meter') drawMeter(ctx, w, h, s);
        else drawStrip(ctx, w, h, s);
      }
    };
    const size = new ResizeObserver(([{ contentRect }]) => {
      w = contentRect.width;
      h = contentRect.height;
      if (!w || !h) return;
      dpi = Math.min(kind === 'field' ? 1.25 : 2, devicePixelRatio, Math.sqrt(1280000 / (w*h)));
      canvas.width = Math.max(1, Math.round(w*dpi));
      canvas.height = Math.max(1, Math.round(h*dpi));
      ctx.setTransform(canvas.width/w, 0, 0, canvas.height/h, 0, 0);
      paint();
    });
    const refresh = () => {
      demo?.abort();
      paints.delete(paint);
      if (!visible) return;
      paints.add(paint);
      if (previewing) {
        demo = new AbortController();
        ambient(demo.signal, () => style.intensity, frame => { sample = frame; paint(); });
      } else paint();
    };
    previewControl.current = active => { previewing = active; refresh(); };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      refresh();
    });
    size.observe(canvas);
    observer.observe(canvas);
    if (scene) {
      window.addEventListener('pointermove', move, { passive: true });
      window.addEventListener('blur', center);
    }
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('blur', center);
      visible = false;
      previewControl.current = null;
      demo?.abort();
      size.disconnect();
      observer.disconnect();
      paints.delete(paint);
    };
  }, [kind]);
  useLayoutEffect(() => previewControl.current?.(preview), [preview, kind]);
  return <canvas aria-hidden="true" className={'music-' + kind} ref={ref} data-level={level} data-theme={theme} />;
}

export function MusicArt({ preview = false }: { preview?: boolean }) {
  return <div className="music-art" aria-hidden="true">
    <MusicCanvas kind="wave" preview={preview} />
  </div>;
}

// Draw the six swatches once. Only the selected preview needs an animation loop.
export function ThemeTile({ theme }: { theme: Theme }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = ref.current!.getContext('2d');
    if (!ctx) return;
    const frame = quietSpectrum();
    frame.phase = 1.65;
    frame.bass = .7;
    frame.mid = .52;
    frame.bands.forEach((_, i) => { frame.bands[i] = .45 + .33 * Math.sin(i * 4); });
    ctx.setTransform(2,0,0,2,0,0);
    ctx.clearRect(0,0,124,44);
    drawScene(ctx,124,44,frame,theme,'high','tile');
  }, [theme]);
  return <canvas width={248} height={88} ref={ref} aria-hidden="true" />;
}

export function MusicRim() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const rim = ref.current!;
    const paint = () => {
      const energy = sound.bass * .7 + sound.mid * .2 + sound.high * .1;
      rim.style.opacity = String(sound.visibility * Math.min(1,.08 + .74*energy + .42*sound.pulse));
    };
    paints.add(paint);
    paint();
    return () => { paints.delete(paint); };
  }, []);
  return <span aria-hidden="true" ref={ref} className="music-rim" />;
}

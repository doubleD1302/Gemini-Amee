import type { Spectrum } from './audio';
import { context2d, makeCanvas, type MusicLevel, type Theme } from './art';
import { createMelody } from './melody';
import { drawScene } from './scenes';

export function createPainter(ctx: CanvasRenderingContext2D, kind: 'wave' | 'field' | 'strip') {
  const canvas = ctx.canvas;
  const melody = kind === 'strip' ? createMelody(ctx) : undefined;
  let previous: ReturnType<typeof makeCanvas> | undefined;
  let changed = 0, lastTheme: Theme | undefined;
  let width = 0, height = 0;
  return (w: number, h: number, level: MusicLevel, theme: Theme, sound: Spectrum, pan: number, intensity: number) => {
    if (melody && sound.ambient) {
      if (lastTheme) ctx.clearRect(0, 0, w, h);
      previous = lastTheme = undefined;
      return;
    }
    if (width !== w || height !== h) {
      width = w; height = h;
      previous = undefined;
    } else if (lastTheme && lastTheme !== theme && sound.visibility && !sound.reduced) {
      previous = makeCanvas(canvas.width, canvas.height);
      context2d(previous)?.drawImage(canvas, 0, 0);
      changed = performance.now();
    }
    lastTheme = theme;
    ctx.clearRect(0, 0, w, h);
    if (melody) melody(w, h, sound, theme, intensity, level);
    else if (kind === 'wave' || sound.visibility) drawScene(ctx, w, h, sound, theme, level, 'hero', pan);
    if (previous) {
      const fade = (performance.now() - changed) / 440;
      if (fade >= 1 || !sound.visibility || sound.reduced) previous = undefined;
      else {
        ctx.save();
        ctx.globalAlpha = 1 - fade*fade*(3 - 2*fade);
        // Blend premultiplied pixels without a brightness spike on overlap.
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillRect(0, 0, w, h);
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(previous, 0, 0, w, h);
        ctx.restore();
      }
    }
  };
}

import type { Spectrum } from './audio';
import { context2d, makeCanvas, type Ctx, type MusicLevel, type Theme } from './art';
import { drawScene } from './scenes';

const excluded = [
  '.studio .st-stage', '.studio .draft-view', '.studio .draft-3d', '.studio .st-assets:not([hidden])',
  '.composer', '.agent-composer', '.cli-composer', '.st-composer', '.co-composer', '.concept-dock',
].join(', ');

function clearWorkAreas(ctx: Ctx) {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  for (const el of document.querySelectorAll(excluded)) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (el.matches('.st-stage,.draft-view,.draft-3d,.st-assets')) {
      ctx.clearRect(r.left-1, r.top-1, r.width+2, r.height+2);
    } else {
      ctx.beginPath();
      ctx.roundRect(r.left, r.top, r.width, r.height, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function createPainter(ctx: CanvasRenderingContext2D, field: boolean) {
  const canvas = ctx.canvas;
  let previous: ReturnType<typeof makeCanvas> | undefined;
  let changed = 0, lastTheme: Theme | undefined;
  let width = 0, height = 0;
  return (w: number, h: number, level: MusicLevel, theme: Theme, sound: Spectrum, pan: number) => {
    if (width !== w || height !== h) {
      width = w; height = h;
      previous = undefined;
    } else if (lastTheme !== theme && sound.visibility && !sound.reduced) {
      previous = makeCanvas(canvas.width, canvas.height);
      context2d(previous)?.drawImage(canvas, 0, 0);
      changed = performance.now();
    }
    lastTheme = theme;
    ctx.clearRect(0, 0, w, h);
    if (!field || sound.visibility) drawScene(ctx, w, h, sound, theme, level, field ? 'field' : 'hero', pan);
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
    if (field && sound.visibility) clearWorkAreas(ctx);
  };
}

// Repeated clicks share the current press instead of snapping the button back.
export function listenForClicks(vivid: boolean) {
  const presses = new Map<HTMLButtonElement, Animation>();
  function click(event: MouseEvent) {
    const button = event.target instanceof Element && event.target.closest('button:enabled');
    if (!(button instanceof HTMLButtonElement) || button.getAttribute('aria-disabled') === 'true' || presses.has(button)) return;
    // Wide controls compress by the same few pixels as small icon buttons.
    const bounds = button.getBoundingClientRect();
    const compression = Math.min(vivid ? .06 : .035, (vivid ? 3 : 1.8) / Math.max(1, bounds.width));
    const press = button.animate([
      { scale: '1', easing: 'cubic-bezier(.2,.6,.4,1)' },
      { scale: String(1-compression), offset: .24, easing: 'cubic-bezier(.2,0,.22,1)' },
      { scale: String(1+compression*.32), offset: .64, easing: 'ease-in-out' },
      { scale: '1' },
    ], { duration: vivid ? 310 : 235 });
    presses.set(button, press);
    press.onfinish = press.oncancel = () => presses.delete(button);
  }
  document.addEventListener('click', click, true);
  return () => {
    document.removeEventListener('click', click, true);
    for (const press of presses.values()) press.cancel();
    presses.clear();
  };
}

// Input timing alone excites the two travelling waves. Keep the same surface
// across keystrokes and stop the frame loop as soon as the last wave decays.
export function listenForTyping(vivid: boolean) {
  let frame = 0, last = 0, width = 0;
  let ctx: CanvasRenderingContext2D | null = null;
  const waves: { start: number; height: number }[] = [];
  function clear() {
    cancelAnimationFrame(frame);
    ctx?.clearRect(0,0,width,30);
    ctx = null;
    frame = last = 0;
    waves.length = 0;
  }
  function draw(now: number) {
    if (!ctx || !ctx.canvas.isConnected) return clear();
    ctx.clearRect(0,0,width,30);
    const duration = vivid ? 850 : 640;
    while (waves.length && now-waves[0].start >= duration) waves.shift();
    if (!waves.length) return clear();
    for (const wave of waves) {
      const t = Math.max(0,(now-wave.start)/duration);
      const amplitude = wave.height * Math.min(1,t*10) * (1-t)**1.6;
      const radius = width*.54*(1-(1-t)**1.55);
      const span = Math.min(width*.27, 46+t*48);
      for (const sign of [-1,1]) {
        const x = width/2 + sign*radius;
        ctx.beginPath();
        ctx.moveTo(x-span,22);
        ctx.bezierCurveTo(x-span*.35,22,x-span*.31,22-amplitude,x,22-amplitude);
        ctx.bezierCurveTo(x+span*.31,22-amplitude,x+span*.35,22,x+span,22);
        ctx.globalAlpha = .82*(1-t);
        ctx.stroke();
        if (vivid) {
          ctx.globalAlpha *= .22;
          ctx.fill();
        }
      }
    }
    frame = requestAnimationFrame(draw);
  }
  function input(event: Event) {
    const target = event.target;
    if (!(target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement)) return;
    const canvas = target.parentElement?.querySelector<HTMLCanvasElement>(':scope > .typing-edge canvas');
    if (!canvas) return;
    if (canvas !== ctx?.canvas) {
      clear();
      width = canvas.clientWidth;
      if (!width) return;
      const dpi = Math.min(devicePixelRatio,2);
      canvas.width = Math.round(width*dpi);
      canvas.height = Math.round(30*dpi);
      ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(dpi,dpi);
      const style = getComputedStyle(canvas);
      const ink = ctx.createLinearGradient(0,0,width,0);
      ink.addColorStop(0, style.getPropertyValue('--work-start') || '#c8f169');
      ink.addColorStop(.5, style.getPropertyValue('--work-mid') || '#dcffc2');
      ink.addColorStop(1, style.getPropertyValue('--work-end') || '#75ebd8');
      ctx.strokeStyle = ctx.fillStyle = ink;
      ctx.lineWidth = vivid ? 1.45 : 1;
    }
    const now = performance.now();
    if (last && now-last < 58) return;
    const rate = last ? Math.max(0,1-(now-last)/330) : 0;
    waves.push({ start: now, height: (vivid ? 13 : 6)*(1+.64*rate) });
    if (waves.length > 7) waves.shift();
    last = now;
    if (!frame) frame = requestAnimationFrame(draw);
  }
  document.addEventListener('input', input, true);
  return () => {
    document.removeEventListener('input', input, true);
    clear();
  };
}

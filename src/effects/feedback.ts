import type { Theme } from '../music/art';

const motion = {
  aurora: [0, 0, 0], galaxy: [0, 0, -2.3], tide: [0, 2, 0],
  sunset: [0, -1.6, 0], blossom: [-.9, -.7, 1.8], neon: [1.8, 0, 0],
} as const;

// Repeated clicks share the current press instead of snapping the button back.
export function listenForClicks(vivid: boolean, theme: Theme) {
  const presses = new Map<HTMLButtonElement, Animation>();
  function click(event: MouseEvent) {
    const button = event.target instanceof Element && event.target.closest('button:enabled');
    if (!(button instanceof HTMLButtonElement) || button.getAttribute('aria-disabled') === 'true' || presses.has(button)) return;
    // Wide controls compress by the same few pixels as small icon buttons.
    const bounds = button.getBoundingClientRect();
    const compression = Math.min(vivid ? .06 : .035, (vivid ? 3 : 1.8) / Math.max(1, bounds.width));
    const [x,y,angle] = motion[theme];
    const amount = vivid ? 1 : .62;
    const offset = (factor: number) => ({
      translate: `${x*amount*factor}px ${y*amount*factor}px`,
      rotate: `${angle*amount*factor*Math.min(1,84/bounds.width)}deg`,
    });
    const press = button.animate([
      { ...offset(0), scale: '1', easing: 'cubic-bezier(.2,.6,.4,1)' },
      { ...offset(1), scale: String(1-compression), offset: .24, easing: 'cubic-bezier(.2,0,.22,1)' },
      { ...offset(-.4), scale: String(1+compression*.32), offset: .64, easing: 'ease-in-out' },
      { ...offset(0), scale: '1' },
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

// Input timing alone drives the theme. Keep the same surface
// across keystrokes and stop the frame loop as soon as the last wave decays.
export function listenForTyping(vivid: boolean, theme: Theme) {
  let frame = 0, last = 0, width = 0;
  let ctx: CanvasRenderingContext2D | null = null;
  const waves: { start: number; height: number; origin: number }[] = [];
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
      const radius = 1-(1-t)**1.9;
      const span = Math.min(width*.27, 46+t*48);
      for (const sign of [-1,1]) {
        const x = wave.origin + ((sign > 0 ? width : 0)-wave.origin)*radius;
        ctx.globalAlpha = .86*(1-t);
        switch (theme) {
          case 'aurora': {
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
            break;
          }
          case 'galaxy': {
            ctx.beginPath();
            ctx.moveTo(x-sign*span,22);
            ctx.quadraticCurveTo(x-sign*span*.35,22,x,22-amplitude);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(x,22-amplitude,1.4+amplitude*.12,0,Math.PI*2);
            ctx.fill();
            break;
          }
          case 'tide':
            for (let i=0;i<3;i++) {
              ctx.beginPath();
              ctx.arc(x-sign*i*12,21-amplitude*(.6+.38*Math.cos(i+5*t)),1.6+(i%2)*1.2,0,Math.PI*2);
              ctx.stroke();
            }
            break;
          case 'sunset':
            ctx.beginPath();
            ctx.arc(x,22,amplitude*.5,Math.PI,2*Math.PI);
            ctx.fill();
            for (let i=1;i<6;i++) {
              const a = Math.PI*i/6;
              ctx.beginPath();
              ctx.moveTo(x+amplitude*.65*Math.cos(a),22-amplitude*.65*Math.sin(a));
              ctx.lineTo(x+amplitude*Math.cos(a),22-amplitude*Math.sin(a));
              ctx.stroke();
            }
            break;
          case 'blossom':
            for (let i=0;i<3;i++) {
              ctx.beginPath();
              ctx.ellipse(x-sign*i*11,21-amplitude*(.6+.37*Math.sin(i+5*t)),4,1.8,sign*(i+4*t),0,Math.PI*2);
              ctx.fill();
            }
            break;
          case 'neon':
            for (let i=-3;i<=3;i++) {
              const height = amplitude*(1-Math.abs(i)/4)*(.74+.26*Math.sin(i*3+9*t));
              ctx.fillRect(x+i*5,22-height,3,height);
            }
            break;
        }
      }
    }
    frame = requestAnimationFrame(draw);
  }
  function input(event: Event) {
    const target = event.target;
    if (event instanceof InputEvent && event.isComposing) return;
    if (!(target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement)) return;
    const canvas = target.parentElement?.querySelector<HTMLCanvasElement>(':scope > .typing-edge canvas');
    if (!canvas) return;
    if (canvas !== ctx?.canvas || canvas.clientWidth !== width) {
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
      ctx.lineWidth = vivid ? 1.85 : 1.3;
      ctx.lineCap = "round";
    }
    const now = performance.now();
    if (last && now-last < 58) return;
    const rate = last ? Math.max(0,1-(now-last)/330) : 0;
    const origin = width*(.5+.13*rate*Math.sin(now*.007));
    waves.push({ start: now, origin, height: (vivid ? 15 : 9)*(1+.44*rate) });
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

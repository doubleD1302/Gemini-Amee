// Animate small, pre-painted elements. No key/text reads, layout measurements,
// React state changes or per-frame JavaScript on the input path.
export function listenForFeedback(typing: boolean, clicks: boolean, vivid: boolean) {
  const waves: (Animation | undefined)[] = [];
  const limit = vivid ? 3 : 2;
  let previous = -Infinity;
  let slot = 0;
  let press: Animation | undefined;
  function input(event: Event) {
    const el = event.target;
    if (!(el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type === 'text'))) return;
    const now = performance.now();
    if (now - previous < (vivid ? 80 : 110)) return;
    const edge = el.parentElement?.querySelector(':scope > .typing-edge');
    if (!edge) return;
    previous = now;
    slot = (slot + 1) % limit;
    waves[slot]?.cancel();
    const x = Math.sin(now * .0035) * 34;
    const index = slot;
    const wave = waves[index] = edge.children[index].animate([
      { transform: `translateX(${x}%) scale(.12, .25)`, opacity: .25 },
      { transform: `translateX(${x}%) scale(.56, .76)`, opacity: 1, offset: .25 },
      { transform: `translateX(${x * .78}%) scale(1.15, 1.1)`, opacity: 0 },
    ], { duration: vivid ? 740 : 580, easing: 'cubic-bezier(.2,.6,.4,1)' });
    wave.onfinish = () => { if (waves[index] === wave) waves[index] = undefined; };
  }
  function click(event: MouseEvent) {
    const button = event.target instanceof Element && event.target.closest('button:enabled');
    if (!button || button.getAttribute('aria-disabled') === 'true') return;
    press?.cancel();
    const animation = press = button.animate([
      { scale: vivid ? '.94' : '.97', opacity: .82 },
      { scale: vivid ? '1.015' : '1', opacity: 1, offset: .65 },
      { scale: '1', opacity: 1 },
    ], { duration: vivid ? 230 : 160, easing: 'ease-out' });
    animation.onfinish = () => { if (press === animation) press = undefined; };
  }
  if (typing) document.addEventListener('input', input, true);
  if (clicks) document.addEventListener('click', click, true);
  return () => {
    document.removeEventListener('input', input, true);
    document.removeEventListener('click', click, true);
    for (const wave of waves) wave?.cancel();
    press?.cancel();
  };
}

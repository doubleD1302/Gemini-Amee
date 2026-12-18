// Repeated clicks share the current press instead of snapping the button back.
export function listenForClicks(vivid: boolean) {
  const presses = new Map<HTMLButtonElement, Animation>();
  function click(event: MouseEvent) {
    const button = event.target instanceof Element && event.target.closest('button:enabled');
    if (!(button instanceof HTMLButtonElement) || button.getAttribute('aria-disabled') === 'true' || presses.has(button)) return;
    const press = button.animate([
      { scale: '1' },
      { scale: vivid ? '.965' : '.98', offset: .38 },
      { scale: '1' },
    ], { duration: vivid ? 240 : 200, easing: 'ease-in-out' });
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

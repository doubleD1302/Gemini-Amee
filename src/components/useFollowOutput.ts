import { useLayoutEffect, useRef } from 'react';

/** Follow the rendered height while the reader is at the bottom of this transcript. */
export function useFollowOutput(viewKey: string | undefined) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = viewport.current;
    const body = content.current;
    if (!box || !body) return;
    let following = true;
    const follow = () => {
      if (following) box.scrollTop = box.scrollHeight;
    };
    const onScroll = () => {
      following = box.scrollHeight - box.clientHeight - box.scrollTop <= 12;
    };
    follow();
    const observer = new ResizeObserver(follow);
    observer.observe(body);
    observer.observe(box);
    box.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      observer.disconnect();
      box.removeEventListener('scroll', onScroll);
    };
  }, [viewKey]);
  return { viewport, content };
}

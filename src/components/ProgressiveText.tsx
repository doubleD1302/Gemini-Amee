import { useLayoutEffect, useRef, useState } from 'react';
import type { MarkdownRendererProps } from './MarkdownDocument';
import { MarkdownRenderer } from './MarkdownRenderer';
import { useFollowOutput } from './useFollowOutput';

const graphemes = new Intl.Segmenter('vi', { granularity: 'grapheme' });

/** The bridge sends whole snapshots. Pace only their presentation, including the last burst. */
function useProgressiveText(content: string, animate: boolean, revealFrom?: string) {
  const [visible, setVisible] = useState(() => {
    if (!animate || revealFrom === undefined) return content;
    return content.startsWith(revealFrom) ? revealFrom : '';
  });
  const cursor = useRef(visible.length);
  const wasAnimating = useRef(animate);
  const lastPaint = useRef(0);

  useLayoutEffect(() => {
    const start = animate && wasAnimating.current ? Math.min(cursor.current, content.length) : 0;
    wasAnimating.current = animate;
    const show = (end: number) => {
      cursor.current = end;
      setVisible(content.slice(0, end));
    };
    if (!animate || start === content.length) {
      show(content.length);
      lastPaint.current = 0;
      return;
    }
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches || document.hidden) {
      show(content.length);
      lastPaint.current = 0;
      return;
    }

    const segments = graphemes.segment(content);
    const boundary = (end: number) => {
      if (!end || end >= content.length) return end;
      const part = segments.containing(end - 1)!;
      return part.index + part.segment.length;
    };
    show(boundary(start));
    // Catch up with a large burst in about half a second. Keep small bursts readable.
    const charsPerMs = Math.max(0.065, (content.length - start) / 480);
    const interval = content.length > 12000 ? 64 : 30;
    let frame = 0;
    if (!lastPaint.current) lastPaint.current = performance.now() - interval;
    const tick = (now: number) => {
      const elapsed = now - lastPaint.current;
      if (elapsed >= interval) {
        const advance = Math.max(1, Math.round(elapsed * charsPerMs));
        show(boundary(Math.min(content.length, cursor.current + advance)));
        lastPaint.current = now;
      }
      if (cursor.current < content.length) frame = requestAnimationFrame(tick);
      else cleanup();
    };
    const finish = () => {
      if (motion.matches || document.hidden) {
        show(content.length);
        cleanup();
      }
    };
    function cleanup() {
      cancelAnimationFrame(frame);
      motion.removeEventListener('change', finish);
      document.removeEventListener('visibilitychange', finish);
      if (cursor.current === content.length) lastPaint.current = 0;
    }
    frame = requestAnimationFrame(tick);
    motion.addEventListener('change', finish);
    document.addEventListener('visibilitychange', finish);
    return cleanup;
  }, [animate, content]);
  return visible;
}

export function ProgressiveMarkdown({ animate, revealFrom, ...props }: MarkdownRendererProps & {
  animate: boolean; revealFrom?: string;
}) {
  const visible = useProgressiveText(props.content, animate, revealFrom);
  return <MarkdownRenderer reply {...props} content={visible} allowApply={props.allowApply && visible === props.content} />;
}

export function LiveAgentProse({ content, revealFrom, onVisible }: { content: string; revealFrom: string; onVisible: (text: string) => void }) {
  const visible = useProgressiveText(content, true, revealFrom);
  useLayoutEffect(() => { onVisible(visible); }, [onVisible, visible]);
  const scroll = useFollowOutput(undefined);
  return <div className="agent-live-prose" ref={scroll.viewport}><div ref={scroll.content}>{visible}</div></div>;
}

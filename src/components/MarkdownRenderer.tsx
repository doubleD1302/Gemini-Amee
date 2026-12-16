import { createContext, lazy, Suspense, useContext } from 'react';
import type { MarkdownRendererProps } from './MarkdownDocument';
import type { ReplyPaths } from '../utils/replyLinks';

const MarkdownDocument = lazy(() => import('./MarkdownDocument'));

export const ReplyProject = createContext<{ paths: ReplyPaths; preview?: MarkdownRendererProps['onOpenFile'] } | null>(null);
export const ReplySession = createContext<string | undefined>(undefined);

export function MarkdownRenderer({ reply, ...props }: MarkdownRendererProps & { reply?: boolean }) {
  const project = useContext(ReplyProject);
  const sessionId = useContext(ReplySession);
  if (!props.content) return null;
  return (
    <Suspense fallback={<div className="markdown-content" aria-busy="true" />}>
      <MarkdownDocument {...props} sessionId={sessionId} replyPaths={reply ? project?.paths : undefined}
        onOpenFile={props.onOpenFile ?? (reply ? project?.preview : undefined)} />
    </Suspense>
  );
}

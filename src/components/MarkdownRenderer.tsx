import { lazy, Suspense } from 'react';
import type { MarkdownRendererProps } from './MarkdownDocument';

const MarkdownDocument = lazy(() => import('./MarkdownDocument'));

export function MarkdownRenderer(props: MarkdownRendererProps) {
  if (!props.content) return null;
  return (
    <Suspense fallback={<div className="markdown-content" aria-busy="true" />}>
      <MarkdownDocument {...props} />
    </Suspense>
  );
}

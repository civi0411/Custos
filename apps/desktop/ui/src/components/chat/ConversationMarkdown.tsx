import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { MARKDOWN_COMPONENTS } from './markdownComponents';
import { stabilizeStreamingMarkdown } from './intelligence/streamingMarkdown';

export { MARKDOWN_COMPONENTS };

const LazyMathMarkdownView = React.lazy(() => import('./MathMarkdownView'));

const LATEX_MATH_PATTERN = /(?:\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?:^|[^\w\\])\$[^\s$][^$\n]*\$)/;

export function hasLatexMathSyntax(text: string): boolean {
  return Boolean(text) && LATEX_MATH_PATTERN.test(text);
}

interface ConversationMarkdownProps {
  text: string;
  isStreaming?: boolean;
}

export const ConversationMarkdown = React.memo(function ConversationMarkdown({
  text,
  isStreaming = false,
}: ConversationMarkdownProps) {
  const renderedText = stabilizeStreamingMarkdown(text, isStreaming);
  const gfmView = (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
      {renderedText}
    </ReactMarkdown>
  );

  if (!hasLatexMathSyntax(renderedText)) {
    return gfmView;
  }

  return (
    <React.Suspense fallback={gfmView}>
      <LazyMathMarkdownView renderedText={renderedText} />
    </React.Suspense>
  );
});

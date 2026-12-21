import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { MARKDOWN_COMPONENTS, buildMarkdownComponents } from './markdownComponents';
import { stabilizeStreamingMarkdown } from './intelligence/streamingMarkdown';
import { splitInlineThinking, ThinkingGhostBlock } from './ThinkingGhostBlock';
import { remarkGroundedTokens } from './tokens/remarkGroundedTokens';
import { useGroundedTokenBatch } from './tokens/useGroundedTokenBatch';
import type { GroundedTokenHost } from './tokens/GroundedTokenRegistry';

export { MARKDOWN_COMPONENTS };

const LazyMathMarkdownView = React.lazy(() => import('./MathMarkdownView'));

const LATEX_MATH_PATTERN = /(?:\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?:^|[^\w\\])\$[^\s$][^$\n]*\$)/;

export function hasLatexMathSyntax(text: string): boolean {
  return Boolean(text) && LATEX_MATH_PATTERN.test(text);
}

interface ConversationMarkdownProps {
  text: string;
  isStreaming?: boolean;
  workspaceRoot?: string;
  tokenHost?: GroundedTokenHost;
}

const MarkdownBlock = React.memo(function MarkdownBlock({
  source,
  isStreaming = false,
  components,
}: {
  source: string;
  isStreaming?: boolean;
  components: ReturnType<typeof buildMarkdownComponents>;
}) {
  if (!source) return null;
  const gfm = (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, [remarkGroundedTokens, { isStreaming }]]}
      components={components}
    >
      {source}
    </ReactMarkdown>
  );
  if (!hasLatexMathSyntax(source)) return gfm;
  return (
    <React.Suspense fallback={gfm}>
      <LazyMathMarkdownView renderedText={source} isStreaming={isStreaming} components={components} />
    </React.Suspense>
  );
});

function splitSettledStreamingPrefix(answer: string): { settled: string; tail: string } {
  const splitAt = answer.lastIndexOf('\n\n');
  if (splitAt <= 0) return { settled: '', tail: answer };
  const candidate = answer.slice(0, splitAt);
  // Keep fenced code/math blocks intact until their closing delimiter arrives.
  const fenceCount = (candidate.match(/```/g) || []).length;
  const mathFenceCount = (candidate.match(/\$\$/g) || []).length;
  if (fenceCount % 2 !== 0 || mathFenceCount % 2 !== 0) {
    return { settled: '', tail: answer };
  }
  return { settled: candidate, tail: answer.slice(splitAt + 2) };
}

export const ConversationMarkdown = React.memo(function ConversationMarkdown({
  text,
  isStreaming = false,
  workspaceRoot,
  tokenHost,
}: ConversationMarkdownProps) {
  const split = splitInlineThinking(text);
  const resolvedTokens = useGroundedTokenBatch(split.answer, { workspaceRoot, enabled: !isStreaming });
  const components = React.useMemo(
    () => buildMarkdownComponents(resolvedTokens, tokenHost),
    [resolvedTokens, tokenHost],
  );
  const { settled, tail } = isStreaming
    ? splitSettledStreamingPrefix(split.answer)
    : { settled: '', tail: split.answer };
  const renderedTail = stabilizeStreamingMarkdown(tail, isStreaming);

  return (
    <>
      {split.thinking && (
        <ThinkingGhostBlock
          thinking={split.thinking}
          isStreaming={isStreaming}
          isActiveThink={split.isThinkingOpen}
        />
      )}
      {settled && <MarkdownBlock source={settled} isStreaming={false} components={components} />}
      {renderedTail && <MarkdownBlock source={renderedTail} isStreaming={isStreaming} components={components} />}
    </>
  );
});

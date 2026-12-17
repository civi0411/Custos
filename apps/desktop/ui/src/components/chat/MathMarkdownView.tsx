import 'katex/dist/katex.min.css';
import type { Components } from 'react-markdown';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { remarkNormalizeChatMath } from './markdownMath';
import { MARKDOWN_COMPONENTS } from './markdownComponents';
import { remarkGroundedTokens } from './tokens/remarkGroundedTokens';

export interface MathMarkdownViewProps {
  renderedText: string;
  isStreaming?: boolean;
  components?: Components;
}

export default function MathMarkdownView({ renderedText, isStreaming = false, components }: MathMarkdownViewProps) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath, remarkNormalizeChatMath, [remarkGroundedTokens, { isStreaming }]]}
      rehypePlugins={[[rehypeKatex, { trust: false, throwOnError: false, strict: false, maxExpand: 1000, maxSize: 20 }]]}
      components={components || MARKDOWN_COMPONENTS}
    >
      {renderedText}
    </ReactMarkdown>
  );
}

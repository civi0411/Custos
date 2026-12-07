import 'katex/dist/katex.min.css';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { remarkNormalizeChatMath } from './markdownMath';
import { MARKDOWN_COMPONENTS } from './markdownComponents';

export interface MathMarkdownViewProps {
  renderedText: string;
}

export default function MathMarkdownView({ renderedText }: MathMarkdownViewProps) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath, remarkNormalizeChatMath]}
      rehypePlugins={[[rehypeKatex, { trust: false, throwOnError: false, strict: false, maxExpand: 1000, maxSize: 20 }]]}
      components={MARKDOWN_COMPONENTS}
    >
      {renderedText}
    </ReactMarkdown>
  );
}

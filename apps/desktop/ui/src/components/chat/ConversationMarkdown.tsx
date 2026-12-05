import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { HighlightedCodeBlock } from './HighlightedCodeBlock';
import { remarkNormalizeChatMath } from './markdownMath';
import { stabilizeStreamingMarkdown } from './intelligence/streamingMarkdown';

interface ConversationMarkdownProps {
  text: string;
  isStreaming?: boolean;
}

export const ConversationMarkdown = React.memo(function ConversationMarkdown({
  text,
  isStreaming = false,
}: ConversationMarkdownProps) {
  const renderedText = stabilizeStreamingMarkdown(text, isStreaming);
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath, remarkNormalizeChatMath]}
      rehypePlugins={[[rehypeKatex, { trust: false, throwOnError: false, strict: false, maxExpand: 1000, maxSize: 20 }]]}
      components={{
        pre({ children }) {
          const child = React.Children.toArray(children)[0];
          if (!React.isValidElement<{ className?: string; children?: React.ReactNode }>(child)) {
            return <pre>{children}</pre>;
          }
          const language = /(?:^|\s)language-([^\s]+)/.exec(child.props.className || '')?.[1];
          return <HighlightedCodeBlock code={String(child.props.children ?? '').replace(/\n$/, '')} language={language} />;
        },
        code({ children, className }) {
          return (
            <code className={className || 'px-1.5 py-0.5 rounded-md bg-surface-2/80 text-fg-editor font-mono text-[0.87em]'}>
              {children}
            </code>
          );
        },
        blockquote({ children }) {
          return (
            <blockquote className="my-3 border-l-2 border-workbench-accent/60 pl-3.5 text-fg-muted italic">
              {children}
            </blockquote>
          );
        },
        table({ children }) {
          return (
            <div className="my-3.5 overflow-x-auto rounded-xl border border-border-subtle">
              <table className="w-full border-collapse text-left text-[13px]">{children}</table>
            </div>
          );
        },
        thead({ children }) {
          return <thead className="bg-surface-1/80 text-[12px] font-semibold text-fg-editor">{children}</thead>;
        },
        th({ children }) {
          return <th className="border-b border-border-subtle px-3 py-2">{children}</th>;
        },
        td({ children }) {
          return <td className="border-b border-border-subtle/60 px-3 py-2 text-fg-editor">{children}</td>;
        },
        a({ href, children, ...rest }) {
          const isExternal = Boolean(href && /^https?:\/\//i.test(href));
          return (
            <a
              {...rest}
              href={href}
              target={isExternal ? '_blank' : undefined}
              rel={isExternal ? 'noopener noreferrer' : undefined}
              onClick={isExternal ? (e) => {
                e.preventDefault();
                if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
                  void import('@tauri-apps/plugin-opener').then(({ openUrl }) => openUrl(href!)).catch(() => window.open(href, '_blank', 'noopener,noreferrer'));
                } else {
                  window.open(href, '_blank', 'noopener,noreferrer');
                }
              } : undefined}
            >
              {children}
            </a>
          );
        }
      }}
    >
      {renderedText}
    </ReactMarkdown>
  );
});

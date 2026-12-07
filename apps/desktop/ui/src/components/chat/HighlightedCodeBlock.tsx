import { memo, useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import hljs from 'highlight.js/lib/core';
import typescript from 'highlight.js/lib/languages/typescript';
import javascript from 'highlight.js/lib/languages/javascript';
import rust from 'highlight.js/lib/languages/rust';
import python from 'highlight.js/lib/languages/python';
import json from 'highlight.js/lib/languages/json';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import xml from 'highlight.js/lib/languages/xml';
import sql from 'highlight.js/lib/languages/sql';
import yaml from 'highlight.js/lib/languages/yaml';
import markdown from 'highlight.js/lib/languages/markdown';
import diff from 'highlight.js/lib/languages/diff';
import go from 'highlight.js/lib/languages/go';

const CORE_LANGUAGES = [
  ['typescript', typescript],
  ['javascript', javascript],
  ['rust', rust],
  ['python', python],
  ['json', json],
  ['bash', bash],
  ['css', css],
  ['xml', xml],
  ['sql', sql],
  ['yaml', yaml],
  ['markdown', markdown],
  ['diff', diff],
  ['go', go],
] as const;

for (const [name, grammar] of CORE_LANGUAGES) {
  if (!hljs.getLanguage(name)) {
    hljs.registerLanguage(name, grammar);
  }
}

export { hljs };

export const HighlightedCodeBlock = memo(function HighlightedCodeBlock({
  code,
  language,
}: { code: string; language?: string }) {
  const [copied, setCopied] = useState(false);

  const highlighted = useMemo(() => {
    // Bound synchronous work while a streamed response is growing.
    if (code.length > 100_000 || /^(text|txt|plaintext|plain|nohighlight)$/i.test(language || '')) return null;
    try {
      if (language) {
        return hljs.getLanguage(language)
          ? hljs.highlight(code, { language, ignoreIllegals: true })
          : null;
      }
      return hljs.highlightAuto(code, ['javascript', 'typescript', 'python', 'rust', 'go', 'json', 'bash', 'sql', 'xml', 'css']);
    } catch {
      return null;
    }
  }, [code, language]);

  const displayLang = language || highlighted?.language || 'text';

  return (
    <div className="my-3.5 min-w-0 rounded-xl overflow-hidden bg-surface-0 border border-border-subtle shadow-xs font-mono text-[12.5px]">
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle/70 bg-surface-1/90 px-3.5 py-1.5 text-[11px] text-fg-muted select-none">
        <span className="lowercase tracking-wide">{displayLang}</span>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(code);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
          }}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
          aria-label="Copy code block"
        >
          {copied ? <Check className="size-3 text-task-active" /> : <Copy className="size-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto leading-[1.6] text-fg-editor">
        {highlighted
          ? <code className="chat-highlight hljs" dangerouslySetInnerHTML={{ __html: highlighted.value }} />
          : <code>{code}</code>}
      </pre>
    </div>
  );
});

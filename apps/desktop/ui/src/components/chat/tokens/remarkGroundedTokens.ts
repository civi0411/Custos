export type GroundedTokenKind = 'run' | 'artifact' | 'claim' | 'file' | 'metric' | 'entity';

export interface ParsedGroundedToken {
  kind: GroundedTokenKind;
  id: string;
  strategy?: string;
  key?: string;
  path?: string;
  line?: number;
  version?: number;
  label?: string;
  streaming?: boolean;
}

const SELF_CLOSING_TAG_RE = /^<(run|artifact|claim|file|metric|entity)\b([^>]*)\/>\s*$/;
const INLINE_SELF_CLOSING_RE = /<(run|artifact|claim|file|metric|entity)\b([^>]*)\/>/g;
const PARTIAL_STREAM_TAG_RE = /(<(?:run|artifact|claim|file|metric|entity)\b[^>]*)$/;
const ATTR_RE = /([a-z_][a-z0-9_]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;

function parseTagAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  let m: RegExpExecArray | null;
  ATTR_RE.lastIndex = 0;
  while ((m = ATTR_RE.exec(raw)) !== null) {
    attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? '';
  }
  return attrs;
}

function buildTokenProps(kind: GroundedTokenKind, rawAttrs: string): Record<string, string> {
  const attrs = parseTagAttrs(rawAttrs);
  const id = attrs.id || attrs.path || attrs.strategy || '';
  return {
    'data-token-kind': kind,
    'data-token-id': id,
    ...(attrs.strategy ? { 'data-token-strategy': attrs.strategy } : {}),
    ...(attrs.key ? { 'data-token-key': attrs.key } : {}),
    ...(attrs.path ? { 'data-token-path': attrs.path } : {}),
    ...(attrs.line ? { 'data-token-line': attrs.line } : {}),
    ...(attrs.version ? { 'data-token-version': attrs.version } : {}),
    ...(attrs.label ? { 'data-token-label': attrs.label } : {}),
  };
}

/**
 * Extracts completed grounded tokens from Markdown while ignoring fenced/inline code blocks.
 */
export function extractGroundedTokensFromMarkdown(markdown: string): ParsedGroundedToken[] {
  const stripped = markdown
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`\n]+`/g, '');
  const seen = new Set<string>();
  const out: ParsedGroundedToken[] = [];
  let m: RegExpExecArray | null;
  INLINE_SELF_CLOSING_RE.lastIndex = 0;
  while ((m = INLINE_SELF_CLOSING_RE.exec(stripped)) !== null) {
    const kind = m[1] as GroundedTokenKind;
    const attrs = parseTagAttrs(m[2]);
    const id = attrs.id || attrs.path || attrs.strategy || '';
    if (!id) continue;
    const dedupe = `${kind}:${id}:${attrs.key || ''}:${attrs.version || ''}:${attrs.line || ''}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    out.push({
      kind,
      id,
      strategy: attrs.strategy || undefined,
      key: attrs.key || undefined,
      path: attrs.path || undefined,
      line: attrs.line ? Number(attrs.line) : undefined,
      version: attrs.version ? Number(attrs.version) : undefined,
      label: attrs.label || undefined,
    });
  }
  return out;
}

export function stableTokenSignature(tokens: ParsedGroundedToken[]): string {
  return tokens
    .map((t) => `${t.kind}:${t.id}:${t.key || ''}:${t.version || ''}:${t.line || ''}:${t.label || ''}`)
    .sort()
    .join('|');
}

/**
 * Remark plugin:
 * - Converts CommonMark MDAST `html` nodes matching our 6 grounded tags into custom `groundedToken` nodes.
 * - Converts unclosed partial streaming tags at the end of `text` nodes into a shimmer placeholder.
 * - Never enables `rehype-raw` and leaves all other HTML untouched.
 */
export function remarkGroundedTokens(options?: { isStreaming?: boolean }) {
  const isStreaming = Boolean(options?.isStreaming);
  return (tree: any) => {
    const visit = (node: any) => {
      if (!node || !Array.isArray(node.children)) return;
      const nextChildren: any[] = [];
      for (const child of node.children) {
        if (child.type === 'code' || child.type === 'inlineCode') {
          nextChildren.push(child);
          continue;
        }
        if (child.type === 'html' && typeof child.value === 'string') {
          const m = SELF_CLOSING_TAG_RE.exec(child.value.trim());
          if (m) {
            nextChildren.push({
              type: 'groundedToken',
              data: {
                hName: 'grounded-token',
                hProperties: buildTokenProps(m[1] as GroundedTokenKind, m[2]),
              },
            });
            continue;
          }
        }
        if (isStreaming && child.type === 'text' && typeof child.value === 'string') {
          const pm = PARTIAL_STREAM_TAG_RE.exec(child.value);
          if (pm) {
            const prefix = child.value.slice(0, pm.index);
            if (prefix) nextChildren.push({ type: 'text', value: prefix });
            nextChildren.push({
              type: 'groundedToken',
              data: {
                hName: 'grounded-token',
                hProperties: {
                  'data-token-kind': 'run',
                  'data-token-id': '',
                  'data-token-label': 'Resolving…',
                  'data-token-streaming': 'true',
                },
              },
            });
            continue;
          }
        }
        visit(child);
        nextChildren.push(child);
      }
      node.children = nextChildren;
    };
    visit(tree);
  };
}

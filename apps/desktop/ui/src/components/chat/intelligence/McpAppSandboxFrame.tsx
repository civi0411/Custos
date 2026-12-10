import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Loader2, Shield } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import { useOptionalStage } from '@/components/stage/StageContext';
import { dispatchStageBridgeMessage, parseStageBridgeMessage } from '@/components/stage/stageBridge';

export interface McpAppSandboxFrameProps {
  serverId: string;
  resourceUri: string;
  title: string;
  toolInput?: Record<string, unknown>;
  toolResult?: unknown;
}

const SANDBOX_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:;";

function wrapSandboxedHtml(rawHtml: string): string {
  const cspTag = `<meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}">`;
  if (/<head[\s>]/i.test(rawHtml)) {
    return rawHtml.replace(/<head([^>]*)>/i, `<head$1>${cspTag}`);
  }
  return `<!doctype html><html><head><meta charset="utf-8">${cspTag}</head><body>${rawHtml}</body></html>`;
}

/**
 * Sandboxed MCP Apps (`ui://`) micro-frontend container.
 * Enforces opaque origin (`sandbox="allow-scripts"` WITHOUT `allow-same-origin`)
 * and strict CSP so untrusted MCP server HTML cannot access parent origin or daemon APIs.
 */
export const McpAppSandboxFrame: React.FC<McpAppSandboxFrameProps> = ({
  serverId,
  resourceUri,
  title,
  toolInput,
  toolResult,
}) => {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const stage = useOptionalStage();
  const { installedWorkbenches } = useAppContext();
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [height, setHeight] = useState(260);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    daemonClient.shared
      .readMcpResource(serverId, resourceUri)
      .then((res) => {
        if (!active) return;
        const first = Array.isArray(res?.contents) ? res.contents[0] : res;
        const body = typeof first?.text === 'string' ? first.text : null;
        if (!body) {
          setError('MCP App resource returned empty HTML content.');
        } else {
          setHtml(wrapSandboxedHtml(body));
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [serverId, resourceUri]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.method === 'ui/size-change' && typeof msg.params?.height === 'number') {
        const clamped = Math.max(120, Math.min(640, Math.round(msg.params.height)));
        setHeight(clamped);
      } else if (msg.method === 'ui/initialize' && msg.id !== undefined) {
        iframeRef.current.contentWindow?.postMessage(
          {
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              protocolVersion: '2026-01-26',
              hostInfo: { name: 'custos-desktop', version: '0.1.0' },
              toolInput: toolInput ?? null,
              toolResult: toolResult ?? null,
            },
          },
          '*',
        );
      } else if (stage) {
        const parsed = parseStageBridgeMessage(msg);
        if (parsed) {
          void dispatchStageBridgeMessage(parsed, {
            artifact: stage.artifact,
            enabledWorkbenches: installedWorkbenches,
            host: stage.host,
            sourceWindow: iframeRef.current.contentWindow,
            onError: (errMsg) => setError(errMsg),
          });
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [installedWorkbenches, stage, toolInput, toolResult]);

  return (
    <div className="my-2 overflow-hidden rounded-xl border border-border-subtle bg-surface-1/70">
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle/70 bg-surface-1 px-3 py-1.5 text-[11px] text-fg-muted">
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <Shield className="size-3 shrink-0 text-workbench-accent" />
          <span className="truncate font-medium text-fg-editor">{title}</span>
          <span className="truncate font-mono text-[9.5px] text-fg-subtle">{resourceUri}</span>
        </span>
        <ExternalLink className="size-3 shrink-0 text-fg-subtle" />
      </div>
      {loading ? (
        <div className="flex h-24 items-center justify-center gap-2 text-xs text-fg-muted">
          <Loader2 className="size-3.5 animate-spin text-workbench-accent" />
          <span>Loading sandboxed MCP App…</span>
        </div>
      ) : error ? (
        <div className="px-3 py-2.5 text-xs text-task-blocked">{error}</div>
      ) : html ? (
        <iframe
          ref={iframeRef}
          title={title}
          sandbox="allow-scripts"
          srcDoc={html}
          style={{ height: `${height}px` }}
          className="w-full border-0 bg-canvas"
        />
      ) : null}
    </div>
  );
};

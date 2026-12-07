import React, { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, Trash2, PlugZap, ChevronDown, ChevronRight, Check } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';

interface McpCatalogTemplate {
  prefix: string;
  displayName: string;
  summary: string;
  command: string;
  args: string[];
  secretRef?: string;
  instantConnect: boolean;
}

const POPULAR_MCP_CONNECTORS: McpCatalogTemplate[] = [
  {
    prefix: 'fetch',
    displayName: 'Web Fetch & Reader',
    summary: 'Fetch web pages and convert HTML to clean Markdown.',
    command: 'uvx',
    args: ['mcp-server-fetch'],
    instantConnect: true,
  },
  {
    prefix: 'filesystem',
    displayName: 'Local Filesystem',
    summary: 'Scoped read/write access to a local folder path.',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem', '.'],
    instantConnect: false,
  },
  {
    prefix: 'github',
    displayName: 'GitHub API',
    summary: 'Issues, PRs, repositories, and code search.',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-github'],
    secretRef: 'GITHUB_PERSONAL_ACCESS_TOKEN',
    instantConnect: false,
  },
  {
    prefix: 'memory',
    displayName: 'Knowledge Graph Memory',
    summary: 'Persistent local entity-relation memory graph.',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-memory'],
    instantConnect: true,
  },
  {
    prefix: 'slack',
    displayName: 'Slack Workspace',
    summary: 'Read channels, threads, and post workspace updates.',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-slack'],
    secretRef: 'SLACK_BOT_TOKEN',
    instantConnect: false,
  },
  {
    prefix: 'postgres',
    displayName: 'PostgreSQL Inspector',
    summary: 'Inspect schemas and run read-only SQL queries.',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-postgres'],
    instantConnect: false,
  },
];

interface McpServerRecord {
  id: string;
  prefix: string;
  display_name: string;
  transport_kind: 'stdio' | 'http';
  command: string | null;
  args: string[];
  url: string | null;
  auth_secret_ref: string | null;
  enabled: boolean;
}

interface McpToolItem {
  name?: string;
  namespaced_name?: string;
  server_prefix?: string;
  tool_name?: string;
  description?: string;
}

export const McpServersPane: React.FC<{ onShowToast: (msg: string) => void }> = ({
  onShowToast,
}) => {
  const [servers, setServers] = useState<McpServerRecord[]>([]);
  const [activePrefixes, setActivePrefixes] = useState<string[]>([]);
  const [tools, setTools] = useState<McpToolItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [connectingPrefix, setConnectingPrefix] = useState<string | null>(null);
  const [showCatalog, setShowCatalog] = useState(true);
  const [showForm, setShowForm] = useState(false);

  const [prefix, setPrefix] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [transportKind, setTransportKind] = useState<'stdio' | 'http'>('stdio');
  const [command, setCommand] = useState('');
  const [argsText, setArgsText] = useState('');
  const [url, setUrl] = useState('');
  const [secretRef, setSecretRef] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await daemonClient.shared.listMcpServers();
      setServers((res.servers ?? []) as McpServerRecord[]);
      setActivePrefixes(res.active_prefixes ?? []);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to load MCP servers');
    } finally {
      setLoading(false);
    }
  }, [onShowToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleQuickConnect = async (tpl: McpCatalogTemplate) => {
    if (!tpl.instantConnect) {
      setPrefix(tpl.prefix);
      setDisplayName(tpl.displayName);
      setTransportKind('stdio');
      setCommand(tpl.command);
      setArgsText(tpl.args.join(' '));
      setUrl('');
      setSecretRef(tpl.secretRef ?? '');
      setShowForm(true);
      return;
    }
    setConnectingPrefix(tpl.prefix);
    try {
      await daemonClient.shared.saveMcpServer({
        prefix: tpl.prefix,
        display_name: tpl.displayName,
        transport_kind: 'stdio',
        command: tpl.command,
        args: tpl.args,
        url: null,
        auth_secret_ref: null,
        enabled: true,
      });
      onShowToast(`Connected "${tpl.displayName}" MCP server`);
      await loadAll();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : `Failed to connect ${tpl.displayName}`);
    } finally {
      setConnectingPrefix(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const parsedArgs = argsText
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean);
      await daemonClient.shared.saveMcpServer({
        prefix: prefix.trim(),
        display_name: (displayName || prefix).trim(),
        transport_kind: transportKind,
        command: transportKind === 'stdio' ? command.trim() : null,
        args: transportKind === 'stdio' ? parsedArgs : [],
        url: transportKind === 'http' ? url.trim() : null,
        auth_secret_ref: secretRef.trim() || null,
        enabled: true,
      });
      setPrefix('');
      setDisplayName('');
      setCommand('');
      setArgsText('');
      setUrl('');
      setSecretRef('');
      setShowForm(false);
      onShowToast('MCP server saved and registered');
      await loadAll();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to save MCP server');
    }
  };

  const handleToggle = async (srv: McpServerRecord) => {
    try {
      await daemonClient.shared.toggleMcpServer(srv.prefix, !srv.enabled);
      await loadAll();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to toggle MCP server');
    }
  };

  const handleDelete = async (targetPrefix: string) => {
    try {
      await daemonClient.shared.deleteMcpServer(targetPrefix);
      onShowToast(`Removed MCP server "${targetPrefix}"`);
      await loadAll();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to delete MCP server');
    }
  };

  const handleProbeTools = async () => {
    setLoading(true);
    try {
      const res = await daemonClient.shared.listMcpTools();
      setTools(res.tools ?? []);
      onShowToast(`Found ${(res.tools ?? []).length} MCP tools`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to refresh MCP tools');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-[var(--color-editor-fg)]">MCP Servers</div>
          <div className="mt-0.5 text-[11px] text-[var(--color-fg-muted)]">
            Connect local or remote MCP tool servers.
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleProbeTools()}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-md border border-[var(--color-border-default)] bg-[var(--color-surface-2)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-3)] disabled:opacity-50"
          >
            <RefreshCw className={`size-3 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Tools</span>
          </button>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="flex items-center gap-1.5 rounded-md border border-[var(--color-border-default)] bg-[var(--color-surface-2)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-3)]"
          >
            <Plus className="size-3" />
            <span>Add Server</span>
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-[var(--color-border-default)] bg-[var(--color-surface-2)]/60">
        <button
          type="button"
          onClick={() => setShowCatalog((v) => !v)}
          aria-expanded={showCatalog}
          className="flex w-full items-center justify-between px-3 py-2 text-left text-[11px] font-semibold text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)] rounded-lg transition"
        >
          <span>Quick-Add Popular Connectors</span>
          {showCatalog ? <ChevronDown className="size-3.5 shrink-0 text-[var(--color-fg-muted)]" /> : <ChevronRight className="size-3.5 shrink-0 text-[var(--color-fg-muted)]" />}
        </button>
        {showCatalog && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 px-3 pb-3 pt-1">
            {POPULAR_MCP_CONNECTORS.map((tpl) => {
              const isConnected = servers.some((s) => s.prefix === tpl.prefix);
              const isBusy = connectingPrefix === tpl.prefix;
              return (
                <div
                  key={tpl.prefix}
                  className="flex items-center justify-between gap-2.5 rounded-lg border border-[var(--color-border-default)] bg-[var(--color-surface-1)] px-2.5 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium text-[var(--color-editor-fg)]">{tpl.displayName}</span>
                      <span className="shrink-0 rounded bg-[var(--color-surface-2)] px-1 py-0.5 font-mono text-[10px] text-[var(--color-fg-muted)]">
                        {tpl.prefix}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[10px] text-[var(--color-fg-muted)]" title={tpl.summary}>
                      {tpl.summary}
                    </p>
                  </div>
                  {isConnected ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded border border-task-active/30 bg-task-active/10 px-2 py-1 text-[10px] font-medium text-task-active">
                      <Check className="size-3 shrink-0" />
                      <span>Connected ✓</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleQuickConnect(tpl)}
                      className="shrink-0 rounded border border-[var(--color-border-default)] bg-[var(--color-surface-2)] px-2 py-1 text-[10px] font-medium text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-3)] disabled:opacity-50"
                    >
                      {isBusy ? 'Connecting…' : tpl.instantConnect ? '+ Connect' : 'Configure'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {showForm && (
        <form onSubmit={(e) => void handleSave(e)} className="grid grid-cols-2 gap-2.5 rounded-lg border border-[var(--color-border-default)] bg-[var(--color-surface-2)] p-3">
          <input
            value={prefix}
            onChange={(e) => setPrefix(e.target.value)}
            placeholder="Prefix (e.g. github)"
            required
            className="rounded border border-[var(--color-border-default)] bg-[var(--color-surface-1)] px-2.5 py-1.5 text-xs text-[var(--color-editor-fg)]"
          />
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Display name"
            className="rounded border border-[var(--color-border-default)] bg-[var(--color-surface-1)] px-2.5 py-1.5 text-xs text-[var(--color-editor-fg)]"
          />
          <select
            value={transportKind}
            onChange={(e) => setTransportKind(e.target.value as 'stdio' | 'http')}
            className="rounded border border-[var(--color-border-default)] bg-[var(--color-surface-1)] px-2.5 py-1.5 text-xs text-[var(--color-editor-fg)]"
          >
            <option value="stdio">stdio (local command)</option>
            <option value="http">http (remote endpoint)</option>
          </select>
          <input
            value={secretRef}
            onChange={(e) => setSecretRef(e.target.value)}
            placeholder="Env secret ref (optional, e.g. GITHUB_TOKEN)"
            className="rounded border border-[var(--color-border-default)] bg-[var(--color-surface-1)] px-2.5 py-1.5 text-xs text-[var(--color-editor-fg)]"
          />
          {transportKind === 'stdio' ? (
            <>
              <input
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder="Command (e.g. npx)"
                required
                className="rounded border border-[var(--color-border-default)] bg-[var(--color-surface-1)] px-2.5 py-1.5 text-xs text-[var(--color-editor-fg)]"
              />
              <input
                value={argsText}
                onChange={(e) => setArgsText(e.target.value)}
                placeholder="Args (space-separated)"
                className="rounded border border-[var(--color-border-default)] bg-[var(--color-surface-1)] px-2.5 py-1.5 text-xs text-[var(--color-editor-fg)]"
              />
            </>
          ) : (
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://..."
              required
              className="col-span-2 rounded border border-[var(--color-border-default)] bg-[var(--color-surface-1)] px-2.5 py-1.5 text-xs text-[var(--color-editor-fg)]"
            />
          )}
          <div className="col-span-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded border border-[var(--color-border-default)] px-3 py-1 text-[11px] text-[var(--color-fg-muted)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded bg-[var(--color-accent)] px-3 py-1 text-[11px] font-medium text-fg-editor"
            >
              Save & Register
            </button>
          </div>
        </form>
      )}

      {servers.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--color-border-default)] p-3 text-center text-[11px] text-[var(--color-fg-muted)]">
          No MCP servers configured yet.
        </div>
      ) : (
        <div className="space-y-2">
          {servers.map((srv) => {
            const isRegistered = activePrefixes.includes(srv.prefix);
            return (
              <div
                key={srv.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-[var(--color-border-default)] bg-[var(--color-surface-2)] px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-editor-fg)]">
                    <PlugZap className="size-3.5 shrink-0" />
                    <span className="truncate">{srv.display_name}</span>
                    <span className="rounded bg-[var(--color-surface-3)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--color-fg-muted)]">
                      {srv.prefix}
                    </span>
                    <span className={`text-[10px] ${isRegistered && srv.enabled ? 'text-task-active' : 'text-[var(--color-fg-muted)]'}`}>
                      {srv.enabled ? (isRegistered ? 'Registered' : 'Pending') : 'Disabled'}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[10px] text-[var(--color-fg-muted)]">
                    {srv.transport_kind === 'stdio'
                      ? `${srv.command ?? ''} ${srv.args.join(' ')}`
                      : srv.url ?? ''}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleToggle(srv)}
                    className="rounded border border-[var(--color-border-default)] px-2 py-1 text-[10px] text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-3)]"
                  >
                    {srv.enabled ? 'Disable' : 'Enable'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(srv.prefix)}
                    aria-label={`Delete ${srv.prefix}`}
                    className="rounded border border-[var(--color-border-default)] p-1 text-[var(--color-fg-muted)] hover:text-task-failed"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tools.length > 0 && (
        <div className="rounded-lg border border-[var(--color-border-default)] bg-[var(--color-surface-2)] p-2.5">
          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--color-fg-muted)]">
            Federated Tools ({tools.length})
          </div>
          <div className="max-h-32 space-y-1 overflow-y-auto">
            {tools.map((t, idx) => {
              const label =
                t.name ||
                t.namespaced_name ||
                (t.server_prefix && t.tool_name
                  ? `${t.server_prefix}__${t.tool_name}`
                  : `tool_${idx}`);
              return (
                <div key={label} className="font-mono text-[11px] text-[var(--color-editor-fg)]">
                  {label}
                  {t.description ? (
                    <span className="ml-2 font-sans text-[10px] text-[var(--color-fg-muted)]">
                      {t.description}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};


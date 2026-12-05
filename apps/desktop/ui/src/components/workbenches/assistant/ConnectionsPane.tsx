import React, { useCallback, useEffect, useState } from 'react';
import { Plug, Plus, RefreshCw, Smartphone, Trash2, Copy, Archive, Power } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { WorkbenchPane, WorkbenchEmptyState, WorkbenchError } from '@/components/common/WorkbenchPane';

const LEGACY_CONTACTS_KEY = 'custos.copilot.contacts.roster';

const MCP_PRESETS: Array<{
  label: string;
  prefix: string;
  displayName: string;
  transportKind: 'stdio' | 'http';
  command?: string;
  args?: string;
  url?: string;
}> = [
  { label: 'Filesystem', prefix: 'fs', displayName: 'Local Filesystem', transportKind: 'stdio', command: 'npx', args: '-y @modelcontextprotocol/server-filesystem .' },
  { label: 'GitHub', prefix: 'github', displayName: 'GitHub', transportKind: 'stdio', command: 'npx', args: '-y @modelcontextprotocol/server-github' },
  { label: 'Web Fetch', prefix: 'fetch', displayName: 'Web Fetch', transportKind: 'stdio', command: 'uvx', args: 'mcp-server-fetch' },
  { label: 'Memory', prefix: 'memory', displayName: 'Knowledge Graph', transportKind: 'stdio', command: 'npx', args: '-y @modelcontextprotocol/server-memory' },
  { label: 'PostgreSQL', prefix: 'postgres', displayName: 'PostgreSQL', transportKind: 'stdio', command: 'npx', args: '-y @modelcontextprotocol/server-postgres postgresql://localhost/mydb' },
  { label: 'Remote HTTP', prefix: 'remote', displayName: 'Remote MCP Server', transportKind: 'http', url: 'https://mcp.example.com/sse' },
];

export interface ConnectionsPaneProps {
  onShowToast?: (msg: string) => void;
  onOpenTab?: (id: OrcaTabId, customUrl?: string, customTitle?: string) => void;
}

export const ConnectionsPane: React.FC<ConnectionsPaneProps> = ({ onShowToast }) => {
  const [servers, setServers] = useState<any[]>([]);
  const [activePrefixes, setActivePrefixes] = useState<string[]>([]);
  const [tools, setTools] = useState<Array<{ name?: string; namespaced_name?: string; server_prefix?: string; tool_name?: string; description?: string }>>([]);
  const [devices, setDevices] = useState<Array<{ device_id: string; device_name: string; revoked: boolean }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toolsError, setToolsError] = useState<string | null>(null);
  const [devicesError, setDevicesError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const [prefix, setPrefix] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [transportKind, setTransportKind] = useState<'stdio' | 'http'>('stdio');
  const [command, setCommand] = useState('');
  const [argsLine, setArgsLine] = useState('');
  const [url, setUrl] = useState('');
  const [saving, setSaving] = useState(false);

  const [hasLegacyContacts, setHasLegacyContacts] = useState(() => {
    try {
      const raw = window.localStorage.getItem(LEGACY_CONTACTS_KEY);
      return Boolean(raw && raw !== '[]');
    } catch {
      return false;
    }
  });

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [serverResult, toolsResult, devicesResult] = await Promise.allSettled([
        daemonClient.listMcpServers(),
        daemonClient.listMcpTools(),
        daemonClient.listMobilePairingDevices(),
      ]);
      if (serverResult.status === 'rejected') throw serverResult.reason;
      const srvRes = serverResult.value;
      setServers(srvRes.servers ?? []);
      setActivePrefixes(srvRes.active_prefixes ?? []);
      if (toolsResult.status === 'fulfilled') {
        setTools(toolsResult.value.tools ?? []);
        setToolsError(null);
      } else {
        setToolsError(String(toolsResult.reason));
      }
      if (devicesResult.status === 'fulfilled') {
        setDevices(devicesResult.value.devices ?? []);
        setDevicesError(null);
      } else {
        setDevicesError(String(devicesResult.reason));
      }
      setError(null);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleMigrateLegacyContacts = async () => {
    try {
      const raw = window.localStorage.getItem(LEGACY_CONTACTS_KEY);
      if (!raw) {
        setHasLegacyContacts(false);
        return;
      }
      const parsed = JSON.parse(raw);
      const lines = Array.isArray(parsed)
        ? parsed.map((item: any) => `- **${item.name}** — \`${item.endpoint || ''}\` (${item.roleOrTime || ''})`)
        : [raw];
      await daemonClient.saveNote({
        title: 'Migrated Contacts Directory',
        content: `# Migrated Copilot Contacts\n\n${lines.join('\n')}`,
        tags: ['migrated', 'contacts'],
      });
      window.localStorage.removeItem(LEGACY_CONTACTS_KEY);
      setHasLegacyContacts(false);
      onShowToast?.('Exported legacy contacts to Notes.');
    } catch (err) {
      onShowToast?.(`Migration failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSaveServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prefix.trim() || !displayName.trim()) return;
    setSaving(true);
    try {
      await daemonClient.saveMcpServer({
        prefix: prefix.trim(),
        display_name: displayName.trim(),
        transport_kind: transportKind,
        ...(transportKind === 'stdio'
          ? {
              command: command.trim(),
              args: argsLine.trim() ? argsLine.trim().split(/\s+/) : [],
            }
          : { url: url.trim() }),
        enabled: true,
      });
      setPrefix('');
      setDisplayName('');
      setCommand('');
      setArgsLine('');
      setUrl('');
      setShowAdd(false);
      onShowToast?.('MCP server registered.');
      await refresh();
    } catch (err) {
      onShowToast?.(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <WorkbenchPane
      toolbar={
        <>
          <span className="wb-meta truncate">
            {servers.length} MCP · {toolsError ? 'Tools unavailable' : `${tools.length} tools`} · {devicesError ? 'Devices unavailable' : `${devices.filter((d) => !d.revoked).length} devices`}
          </span>
          <span className="wb-toolbar-spacer" />
          <button
            type="button"
            className="canvas-open-button"
            onClick={() => setShowAdd((v) => !v)}
          >
            <Plus size={12} />
            Add MCP Server
          </button>
          <button
            type="button"
            className="wb-icon-button"
            title="Refresh"
            aria-label="Refresh connections"
            onClick={() => void refresh()}
          >
            <RefreshCw size={14} />
          </button>
        </>
      }
    >
      <WorkbenchError message={error} onRetry={() => void refresh()} />

      {hasLegacyContacts && (
        <div className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-lg border border-task-blocked/30 bg-task-blocked/10 px-3 py-2 text-xs">
          <div className="flex items-center gap-2 text-fg-editor">
            <Archive className="size-3.5 text-task-blocked shrink-0" />
            <span>Legacy local-only Contacts detected in browser storage.</span>
          </div>
          <button
            type="button"
            onClick={() => void handleMigrateLegacyContacts()}
            className="rounded border border-border-subtle bg-surface-1 px-2.5 py-1 text-[11px] font-medium text-fg-editor hover:bg-surface-2 cursor-pointer"
          >
            Export to Note
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {showAdd && (
          <form
            onSubmit={(e) => void handleSaveServer(e)}
            className="max-w-3xl rounded-xl border border-border-default bg-surface-1 p-4 space-y-3 text-xs"
          >
          <div className="space-y-1.5">
            <span className="text-[10.5px] font-medium uppercase tracking-wider text-fg-muted">Quick Presets</span>
            <div className="flex flex-wrap gap-1.5">
              {MCP_PRESETS.map((preset) => (
                <button
                  key={preset.prefix}
                  type="button"
                  onClick={() => {
                    setPrefix(preset.prefix);
                    setDisplayName(preset.displayName);
                    setTransportKind(preset.transportKind);
                    setCommand(preset.command ?? '');
                    setArgsLine(preset.args ?? '');
                    setUrl(preset.url ?? '');
                  }}
                  className="rounded-md border border-border-subtle bg-surface-2 px-2 py-1 text-[11px] text-fg-editor hover:border-workbench-accent/50 cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="text-fg-muted">Prefix</span>
              <input
                value={prefix}
                onChange={(e) => setPrefix(e.target.value)}
                placeholder="gmail"
                required
                className="mt-1 w-full rounded border border-border-subtle bg-surface-2 px-2.5 py-1.5 font-mono text-fg-editor"
              />
            </label>
            <label className="block">
              <span className="text-fg-muted">Display Name</span>
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Gmail MCP"
                required
                className="mt-1 w-full rounded border border-border-subtle bg-surface-2 px-2.5 py-1.5 text-fg-editor"
              />
            </label>
            <label className="block">
              <span className="text-fg-muted">Transport</span>
              <select
                value={transportKind}
                onChange={(e) => setTransportKind(e.target.value as 'stdio' | 'http')}
                className="mt-1 w-full rounded border border-border-subtle bg-canvas-inset px-2.5 py-1.5 text-fg-editor"
              >
                <option value="stdio">Stdio Process</option>
                <option value="http">HTTP / SSE</option>
              </select>
            </label>
          </div>

          {transportKind === 'stdio' ? (
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-fg-muted">Command</span>
                <input
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder="npx"
                  required
                  className="mt-1 w-full rounded border border-border-subtle bg-surface-2 px-2.5 py-1.5 font-mono text-fg-editor"
                />
              </label>
              <label className="block">
                <span className="text-fg-muted">Args (space separated)</span>
                <input
                  value={argsLine}
                  onChange={(e) => setArgsLine(e.target.value)}
                  placeholder="-y @modelcontextprotocol/server-slack"
                  className="mt-1 w-full rounded border border-border-subtle bg-surface-2 px-2.5 py-1.5 font-mono text-fg-editor"
                />
              </label>
            </div>
          ) : (
            <label className="block">
              <span className="text-fg-muted">Endpoint URL</span>
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://mcp.example.com/sse"
                required
                className="mt-1 w-full rounded border border-border-subtle bg-surface-2 px-2.5 py-1.5 font-mono text-fg-editor"
              />
            </label>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded border border-border-subtle px-3 py-1.5 text-fg-muted hover:text-fg-editor"
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className="canvas-open-button">
              {saving ? 'Connecting…' : 'Save Connector'}
            </button>
          </div>
          </form>
        )}

        <section className="space-y-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
            MCP Connectors
          </h2>
          {loading && servers.length === 0 ? (
            <WorkbenchEmptyState title="Loading connectors…" busy />
          ) : servers.length === 0 ? (
            <WorkbenchEmptyState
              title="No MCP servers configured"
              description="Connect Slack, Gmail, Calendar, Notion, GitHub, or custom stdio/HTTP MCP servers to unlock Copilot & Outbox actions."
              action={
                !showAdd ? (
                  <button type="button" onClick={() => setShowAdd(true)} className="canvas-open-button">
                    <Plus size={12} />
                    Add MCP Server
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="space-y-2">
              {servers.map((srv) => {
                const isLive = activePrefixes.includes(srv.prefix);
                const discoveredTools = tools.filter(
                  (t) => (t.server_prefix || t.namespaced_name?.split('__')[0] || t.name?.split('__')[0]) === srv.prefix
                ).length;
                const statusLabel = !srv.enabled
                  ? 'paused'
                  : !isLive
                    ? 'offline'
                    : discoveredTools > 0
                      ? `connected · ${discoveredTools} tools`
                      : 'registered · 0 tools';
                const statusClass = !srv.enabled || !isLive
                  ? 'bg-surface-2 text-fg-subtle'
                  : discoveredTools > 0
                    ? 'bg-task-active/15 text-task-active'
                    : 'bg-task-blocked/15 text-task-blocked';
                return (
                  <div
                    key={srv.prefix}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface-1 p-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Plug className="size-3.5 text-workbench-accent shrink-0" />
                        <span className="font-semibold text-fg-editor truncate">{srv.display_name}</span>
                        <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
                          mcp://{srv.prefix}
                        </span>
                        <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${statusClass}`}>
                          {statusLabel}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-[10.5px] text-fg-subtle truncate">
                        {srv.transport_kind === 'http'
                          ? srv.url
                          : `${srv.command ?? ''} ${(srv.args ?? []).join(' ')}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void daemonClient
                            .toggleMcpServer(srv.prefix, !srv.enabled)
                            .then(refresh)
                            .catch((err) => onShowToast?.(`Could not toggle connector: ${err instanceof Error ? err.message : String(err)}`))
                        }
                        className="rounded border border-border-subtle px-2 py-1 text-[11px] text-fg-editor hover:bg-surface-2 cursor-pointer flex items-center gap-1"
                      >
                        <Power size={11} />
                        {srv.enabled ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        title="Remove connector"
                        onClick={() => {
                          if (typeof window !== 'undefined' && !window.confirm(`Remove connector mcp://${srv.prefix}?`)) return;
                          void daemonClient
                            .deleteMcpServer(srv.prefix)
                            .then(refresh)
                            .catch((err) => onShowToast?.(`Could not remove connector: ${err instanceof Error ? err.message : String(err)}`));
                        }}
                        className="rounded border border-border-subtle p-1.5 text-task-failed hover:bg-task-failed/15 cursor-pointer"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {toolsError ? <p className="mx-4 text-xs text-task-blocked" role="alert">Could not load federated tools: {toolsError}</p> : tools.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
              Federated Tools ({tools.length})
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {tools.map((tool, idx) => {
                const uri =
                  tool.server_prefix && tool.tool_name
                    ? `mcp://${tool.server_prefix}/${tool.tool_name}`
                    : tool.name
                      ? tool.name.includes('__')
                        ? `mcp://${tool.name.replace('__', '/')}`
                        : `mcp://${tool.name}`
                      : tool.namespaced_name || '';
                return (
                  <div
                    key={uri || idx}
                    className="flex items-start justify-between gap-2 rounded-lg border border-border-subtle bg-surface-1 p-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] font-medium text-fg-editor truncate">
                        {uri}
                      </div>
                      {tool.description && (
                        <p className="mt-0.5 text-[11px] text-fg-muted line-clamp-2">
                          {tool.description}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      title="Copy MCP URI"
                      onClick={() => {
                        void navigator.clipboard?.writeText(uri);
                        onShowToast?.(`Copied ${uri}`);
                      }}
                      className="rounded border border-border-subtle p-1 text-fg-muted hover:text-fg-editor cursor-pointer shrink-0"
                    >
                      <Copy size={11} />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <section className="space-y-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
            Paired Mobile &amp; Companion Devices
          </h2>
          {devicesError ? (
            <p className="text-xs text-task-blocked" role="alert">Could not load paired devices: {devicesError}</p>
          ) : devices.length === 0 ? (
            <p className="text-xs text-fg-subtle">
              No companion devices paired yet. Pair your phone from Settings to receive push alerts and approve Outbox actions remotely.
            </p>
          ) : (
            <div className="space-y-1.5">
              {devices.map((dev) => (
                <div
                  key={dev.device_id}
                  className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface-1 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <Smartphone className="size-3.5 text-fg-muted" />
                    <span className="font-medium text-fg-editor">{dev.device_name}</span>
                    <span className="font-mono text-[10px] text-fg-subtle">{dev.device_id}</span>
                  </div>
                  <span className="font-mono text-[10px] text-fg-muted">
                    {dev.revoked ? 'revoked' : 'active'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </WorkbenchPane>
  );
};

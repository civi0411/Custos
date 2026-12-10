import type { MobileWorkbenchId } from '../domain/CustosThemeTokens';
import type { MobileWorkspace, ParsedGitHubTarget } from '../domain/MobileModels';
import type { DaemonTransportPort } from '../domain/TransportPorts';

export type MobileWorkbenchPackageState = 'builtin' | 'active' | 'disabled' | 'not_installed';

export interface MobileGitHubOverview {
  installed: boolean;
  gh_version?: string | null;
  authenticated: boolean;
  viewer?: {
    login: string;
    name?: string | null;
    avatar_url?: string | null;
    html_url?: string | null;
    public_repos?: number;
  } | null;
  accounts: Array<{
    host: string;
    user: string;
    active: boolean;
    git_protocol?: string;
    scopes?: string[];
  }>;
  git_identity?: { name?: string | null; email?: string | null };
  rate_limit?: { core?: { limit: number; remaining: number } | null } | null;
}

export interface MobileGitHubRepo {
  nameWithOwner: string;
  description?: string | null;
  url: string;
  isPrivate: boolean;
  primaryLanguage?: { name?: string } | null;
}

export interface MobileGitHubPr {
  number: number;
  title: string;
  isDraft: boolean;
  url: string;
  headRefName: string;
  baseRefName: string;
}

export interface MobileGitHubIssue {
  number: number;
  title: string;
  url: string;
  labels?: Array<{ name: string }>;
}

export interface MobileGitHubRun {
  databaseId: number;
  displayTitle: string;
  workflowName: string;
  status: string;
  conclusion?: string | null;
  headBranch?: string;
  url: string;
  createdAt?: string;
}

export function parseGitHubTarget(raw: string): ParsedGitHubTarget | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(
    /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/(pull|issues)\/(\d+))?(?:[/?#].*)?$/i,
  );
  if (urlMatch) {
    const owner = urlMatch[1];
    const repo = urlMatch[2];
    const segment = urlMatch[3]?.toLowerCase();
    const num = urlMatch[4] ? Number(urlMatch[4]) : undefined;
    return {
      owner,
      repo,
      slug: `${owner}/${repo}`,
      kind: segment === 'pull' ? 'pr' : segment === 'issues' ? 'issue' : 'repo',
      number: num,
    };
  }

  const slugMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:#(\d+))?$/);
  if (slugMatch && !trimmed.includes('..') && !trimmed.startsWith('/')) {
    const owner = slugMatch[1];
    const repo = slugMatch[2];
    const num = slugMatch[3] ? Number(slugMatch[3]) : undefined;
    return {
      owner,
      repo,
      slug: `${owner}/${repo}`,
      kind: num ? 'issue' : 'repo',
      number: num,
    };
  }

  return null;
}

/** OOP service managing Account/GitHub setup, repo cloning, PRs/CI, and Host Preferences on Mobile. */
export class SetupAndSettingsService {
  constructor(private readonly transport: DaemonTransportPort) {}

  getGitHubOverview(): Promise<MobileGitHubOverview> {
    return this.transport.call<MobileGitHubOverview>('v1.github.overview', {});
  }

  async listGitHubRepos(limit = 25, query?: string): Promise<MobileGitHubRepo[]> {
    const cleanQuery = query?.trim();
    const res = await this.transport.call<{ repos?: MobileGitHubRepo[] }>('v1.github.repos.list', {
      limit,
      ...(cleanQuery ? { query: cleanQuery } : {}),
    });
    return res?.repos ?? [];
  }

  async cloneGitHubRepo(
    repo: string,
    targetDir?: string,
  ): Promise<{
    ok: boolean;
    repo: string;
    path: string;
    workspace: MobileWorkspace | null;
  }> {
    const res = await this.transport.call<{
      ok?: boolean;
      repo?: string;
      path?: string;
      workspace?: Record<string, unknown> | null;
    }>('v1.github.repos.clone', {
      repo: repo.trim(),
      register_workspace: true,
      ...(targetDir?.trim() ? { target_dir: targetDir.trim() } : {}),
    });
    const rawWs = res?.workspace && typeof res.workspace === 'object' ? res.workspace : null;
    const workspace: MobileWorkspace | null = rawWs?.id
      ? {
          id: String(rawWs.id),
          name: String(rawWs.name ?? repo.split('/').pop() ?? 'Workspace'),
          projectName: String(rawWs.name ?? repo.split('/').pop() ?? 'Workspace'),
          branch: String(
            (rawWs.kind as Record<string, unknown> | undefined)?.branch ?? rawWs.branch ?? 'main',
          ),
          path: String(rawWs.path ?? res?.path ?? ''),
          status: String(rawWs.status ?? 'active'),
          isPrimary: true,
          githubRepo: repo.trim(),
          kindType: 'git',
        }
      : null;
    return {
      ok: Boolean(res?.ok ?? true),
      repo: String(res?.repo ?? repo.trim()),
      path: String(res?.path ?? ''),
      workspace,
    };
  }

  activateGitHubDefaults(host = 'github.com'): Promise<{
    ok: boolean;
    account: { host: string; user: string };
    bound_workspaces: string[];
    already_bound_count: number;
  }> {
    return this.transport.call('v1.github.activate_defaults', { host });
  }

  async listWorkspacePrs(workspaceId: string): Promise<{ repo: string; prs: MobileGitHubPr[] }> {
    const res = await this.transport.call<{ repo?: string; prs?: MobileGitHubPr[] }>(
      'v1.github.prs.list',
      { workspace_id: workspaceId, state: 'open', limit: 15 },
    );
    return { repo: res?.repo ?? '', prs: res?.prs ?? [] };
  }

  async createWorkspacePr(
    workspaceId: string,
    input: { title: string; body?: string; base?: string; draft?: boolean },
  ): Promise<{ url?: string; number?: number; title?: string }> {
    return this.transport.call<{ url?: string; number?: number; title?: string }>(
      'v1.github.prs.create',
      {
        workspace_id: workspaceId,
        title: input.title.trim(),
        body: input.body?.trim() ?? '',
        ...(input.base?.trim() ? { base: input.base.trim() } : {}),
        draft: Boolean(input.draft),
      },
    );
  }

  async listWorkspaceIssues(
    workspaceId: string,
  ): Promise<{ repo: string; issues: MobileGitHubIssue[] }> {
    const res = await this.transport.call<{ repo?: string; issues?: MobileGitHubIssue[] }>(
      'v1.github.issues.list',
      { workspace_id: workspaceId, state: 'open', limit: 15 },
    );
    return { repo: res?.repo ?? '', issues: res?.issues ?? [] };
  }

  async listWorkspaceRuns(
    workspaceId: string,
    limit = 8,
  ): Promise<{ repo: string; runs: MobileGitHubRun[] }> {
    const res = await this.transport.call<{ repo?: string; runs?: MobileGitHubRun[] }>(
      'v1.github.runs.list',
      { workspace_id: workspaceId, limit },
    );
    return { repo: res?.repo ?? '', runs: res?.runs ?? [] };
  }

  getSettings(): Promise<Record<string, string>> {
    return this.transport.call<Record<string, string>>('v1.settings.get', {});
  }

  saveSettings(updates: Record<string, string>): Promise<Record<string, string>> {
    return this.transport.call<Record<string, string>>('v1.settings.set', updates);
  }

  getStorageStats(): Promise<Record<string, unknown>> {
    return this.transport.call<Record<string, unknown>>('v1.system.storage.stats', {});
  }

  getStorageQuota(): Promise<Record<string, unknown>> {
    return this.transport.call<Record<string, unknown>>('v1.system.storage.quota.get', {});
  }

  pruneStorage(): Promise<Record<string, unknown>> {
    return this.transport.call<Record<string, unknown>>('v1.system.storage.prune', {
      prune_expired_commands: true,
      prune_outbox_messages: true,
      prune_telemetry_older_than_days: 14,
      vacuum: true,
    });
  }

  getSystemMetrics(): Promise<Record<string, unknown>> {
    return this.transport.call<Record<string, unknown>>('v1.system.metrics', {});
  }

  getHealth(): Promise<{ appVersion?: string; hostPlatform?: string; protocolVersion?: string }> {
    return this.transport.call('v1.health', {});
  }

  async getWorkbenchStates(): Promise<Record<MobileWorkbenchId, MobileWorkbenchPackageState>> {
    const states: Record<MobileWorkbenchId, MobileWorkbenchPackageState> = {
      copilot: 'builtin',
      coding: 'not_installed',
      research: 'not_installed',
      quant: 'not_installed',
    };
    type InventoryResponse = {
      items?: Array<{
        component_id?: string;
        state?: string;
        availability?: string;
        enabled_in_profile?: string | null;
        is_enabled?: boolean;
      }>;
    };
    const res = await this.transport
      .call<InventoryResponse>('v1.packages.list_inventory', {})
      .catch(() => this.transport.call<InventoryResponse>('packages.list_inventory', {}));
    const stateRank: Record<MobileWorkbenchPackageState, number> = {
      not_installed: 0,
      disabled: 1,
      active: 2,
      builtin: 3,
    };
    for (const item of res?.items ?? []) {
      const raw = String(item.component_id ?? '').toLowerCase();
      const id: MobileWorkbenchId | null =
        raw === 'assistant' || raw === 'copilot'
          ? 'copilot'
          : raw === 'coding' || raw === 'engineering'
            ? 'coding'
            : raw === 'research'
              ? 'research'
              : raw === 'quant'
                ? 'quant'
                : null;
      if (!id) continue;
      const isEnabled =
        (item.state === 'builtin' || item.state === 'installed') &&
        item.enabled_in_profile !== '0' &&
        item.is_enabled !== false;
      let candidate: MobileWorkbenchPackageState = 'not_installed';
      if (item.availability === 'builtin' && id === 'copilot') {
        candidate = 'builtin';
      } else if (item.availability === 'active') {
        candidate = 'active';
      } else if (item.availability === 'disabled' || item.availability === 'bundled_ready') {
        candidate = 'disabled';
      } else if (item.availability === 'not_installed') {
        candidate = 'not_installed';
      } else if (id === 'copilot' && item.state === 'builtin') {
        candidate = 'builtin';
      } else if (isEnabled) {
        candidate = 'active';
      } else if (
        item.state === 'builtin' ||
        item.state === 'installed' ||
        item.state === 'disabled' ||
        item.state === 'discovered'
      ) {
        candidate = 'disabled';
      }
      if (stateRank[candidate] > stateRank[states[id]]) {
        states[id] = candidate;
      }
    }
    return states;
  }
}

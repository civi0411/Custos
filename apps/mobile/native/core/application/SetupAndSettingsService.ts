import type { DaemonTransportPort } from '../domain/TransportPorts';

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

/** OOP service managing separate Setup (GitHub/Connections) and Settings (Preferences/Storage) on Mobile. */
export class SetupAndSettingsService {
  constructor(private readonly transport: DaemonTransportPort) {}

  getGitHubOverview(): Promise<MobileGitHubOverview> {
    return this.transport.call<MobileGitHubOverview>('v1.github.overview', {});
  }

  async listGitHubRepos(limit = 15): Promise<MobileGitHubRepo[]> {
    const res = await this.transport.call<{ repos?: MobileGitHubRepo[] }>('v1.github.repos.list', {
      limit,
    });
    return res?.repos ?? [];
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

  async listWorkspaceIssues(
    workspaceId: string,
  ): Promise<{ repo: string; issues: MobileGitHubIssue[] }> {
    const res = await this.transport.call<{ repo?: string; issues?: MobileGitHubIssue[] }>(
      'v1.github.issues.list',
      { workspace_id: workspaceId, state: 'open', limit: 15 },
    );
    return { repo: res?.repo ?? '', issues: res?.issues ?? [] };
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
}

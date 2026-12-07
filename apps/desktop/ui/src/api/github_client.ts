import { daemonClient } from './daemon_client';
import type {
  GitHubAccountEntry,
  GitHubIssueItem,
  GitHubOverviewResponse,
  GitHubPrItem,
  GitHubRepoItem,
  GitHubRunItem,
  GitRepositorySummary,
} from '@/types/domain/github';

/** Dedicated OOP service for GitHub Hub, repo cloning, PRs, issues, CI runs, and remote Git sync. */
class GitHubClient {
  getOverview(): Promise<GitHubOverviewResponse> {
    return daemonClient.request<GitHubOverviewResponse>('v1.github.overview', {});
  }

  listAccounts(): Promise<{ installed?: boolean; accounts: GitHubAccountEntry[] }> {
    return daemonClient.request('v1.github.accounts', {});
  }

  listRepos(query?: string, limit = 30): Promise<{ repos: GitHubRepoItem[] }> {
    return daemonClient.request('v1.github.repos.list', {
      query: query?.trim() || undefined,
      limit,
    });
  }

  cloneRepo(params: {
    repo: string;
    targetDir?: string;
    registerWorkspace?: boolean;
  }): Promise<{ ok: boolean; repo: string; path: string; workspace?: any }> {
    return daemonClient.request('v1.github.repos.clone', {
      repo: params.repo,
      target_dir: params.targetDir || undefined,
      register_workspace: params.registerWorkspace ?? true,
    });
  }

  listPrs(workspaceId: string, state: 'open' | 'closed' | 'all' = 'open'): Promise<{ repo: string; prs: GitHubPrItem[] }> {
    return daemonClient.request('v1.github.prs.list', { workspace_id: workspaceId, state });
  }

  createPr(
    workspaceId: string,
    params: { title: string; body?: string; base?: string; draft?: boolean }
  ): Promise<{ ok: boolean; repo: string; url: string }> {
    return daemonClient.request('v1.github.prs.create', {
      workspace_id: workspaceId,
      title: params.title,
      body: params.body || '',
      base: params.base || undefined,
      draft: params.draft ?? false,
    });
  }

  listIssues(workspaceId: string, state: 'open' | 'closed' | 'all' = 'open'): Promise<{ repo: string; issues: GitHubIssueItem[] }> {
    return daemonClient.request('v1.github.issues.list', { workspace_id: workspaceId, state });
  }

  listRuns(workspaceId: string, limit = 8): Promise<{ repo: string; runs: GitHubRunItem[] }> {
    return daemonClient.request('v1.github.runs.list', { workspace_id: workspaceId, limit });
  }

  setGitIdentity(name: string, email: string): Promise<{ name: string; email: string }> {
    return daemonClient.request('v1.github.git_identity.set', { name, email });
  }

  activateDefaults(host = 'github.com'): Promise<{
    ok: boolean;
    account: { host: string; user: string };
    bound_workspaces: string[];
    already_bound_count: number;
    settings_updated: boolean;
  }> {
    return daemonClient.request('v1.github.activate_defaults', { host });
  }

  getRepository(workspaceId: string): Promise<GitRepositorySummary> {
    return daemonClient.request('v1.workspace.git.repository', { workspace_id: workspaceId });
  }

  bindWorkspaceAccount(
    workspaceId: string,
    account: { host: string; user: string } | null
  ): Promise<GitRepositorySummary> {
    return daemonClient.request('v1.workspace.git.account', {
      workspace_id: workspaceId,
      account,
    });
  }

  fetchRemote(workspaceId: string, remote = 'origin'): Promise<GitRepositorySummary> {
    return daemonClient.request('v1.workspace.git.fetch', { workspace_id: workspaceId, remote });
  }

  pullRemote(workspaceId: string, remote = 'origin'): Promise<GitRepositorySummary> {
    return daemonClient.request('v1.workspace.git.pull', { workspace_id: workspaceId, remote });
  }

  pushRemote(workspaceId: string, remote = 'origin', setUpstream = true): Promise<GitRepositorySummary> {
    return daemonClient.request('v1.workspace.git.push', {
      workspace_id: workspaceId,
      remote,
      set_upstream: setUpstream,
    });
  }
}

export const githubClient = new GitHubClient();

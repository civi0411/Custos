export interface GitHubAccountEntry {
  host: string;
  user: string;
  active: boolean;
  state?: string;
  source?: string;
  git_protocol?: string;
  scopes?: string[];
}

export interface GitHubViewerInfo {
  login: string;
  name?: string | null;
  email?: string | null;
  avatar_url?: string | null;
  html_url?: string | null;
  bio?: string | null;
  public_repos?: number;
  total_private_repos?: number;
}

export interface GitHubRateBucket {
  limit: number;
  remaining: number;
  reset: number;
  used: number;
}

export interface GitHubOverviewResponse {
  installed: boolean;
  gh_version?: string | null;
  authenticated: boolean;
  viewer?: GitHubViewerInfo | null;
  accounts: GitHubAccountEntry[];
  git_identity: {
    name?: string | null;
    email?: string | null;
  };
  rate_limit?: {
    core?: GitHubRateBucket | null;
    search?: GitHubRateBucket | null;
    graphql?: GitHubRateBucket | null;
  } | null;
}

export interface GitHubRepoItem {
  nameWithOwner: string;
  name: string;
  owner?: { login?: string };
  description?: string | null;
  url: string;
  sshUrl?: string;
  isPrivate: boolean;
  defaultBranchRef?: { name?: string } | null;
  primaryLanguage?: { name?: string } | null;
  stargazerCount?: number;
  updatedAt?: string;
  viewerPermission?: string;
}

export interface GitHubPrItem {
  number: number;
  title: string;
  state: string;
  isDraft: boolean;
  url: string;
  headRefName: string;
  baseRefName: string;
  author?: { login?: string };
  updatedAt?: string;
  reviewDecision?: string | null;
  statusCheckRollup?: Array<{ state?: string; conclusion?: string; status?: string }>;
  additions?: number;
  deletions?: number;
}

export interface GitHubIssueItem {
  number: number;
  title: string;
  state: string;
  url: string;
  author?: { login?: string };
  labels?: Array<{ name: string; color?: string }>;
  updatedAt?: string;
  comments?: Array<unknown>;
}

export interface GitHubRunItem {
  databaseId: number;
  displayTitle: string;
  workflowName: string;
  status: string;
  conclusion?: string | null;
  headBranch?: string;
  url: string;
  createdAt?: string;
}

export interface GitRepositorySummary {
  checkout_path: string;
  branch?: string | null;
  head?: string | null;
  dirty: boolean;
  remotes: Array<{ name: string; fetch_url: string; push_url: string }>;
  github_account?: { host: string; user: string } | null;
  sync_output?: string;
}

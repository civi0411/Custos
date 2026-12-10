import type {
  MobileDiffFile,
  MobileFileEntry,
  MobileFileSearchMatch,
  WorkspaceSourceControlState,
} from '../domain/MobileModels';
import type { DaemonTransportPort } from '../domain/TransportPorts';

function mapDiffEntries(raw: unknown, defaultStaged: boolean): MobileDiffFile[] {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(obj.files)
      ? obj.files
      : [];
  return (list as Array<Record<string, unknown>>).map((f) => ({
    path: String(f.path ?? f.file_path ?? ''),
    oldPath: f.old_path ? String(f.old_path) : f.oldPath ? String(f.oldPath) : null,
    status: String(f.status ?? 'modified'),
    isStaged: Boolean(f.is_staged ?? f.isStaged ?? defaultStaged),
    additions: Number(f.additions ?? f.lines_added ?? 0),
    deletions: Number(f.deletions ?? f.lines_removed ?? 0),
    hunks: typeof f.diff === 'string' ? f.diff : typeof f.patch === 'string' ? f.patch : undefined,
  }));
}

export class SourceControlService {
  constructor(private readonly transport: DaemonTransportPort) {}

  async loadSourceControl(workspaceId: string): Promise<WorkspaceSourceControlState> {
    const [unstagedRes, stagedRes, repoRes] = await Promise.allSettled([
      this.transport.call<Record<string, unknown>>('v1.workspace.diff', {
        workspace_id: workspaceId,
        staged: false,
      }),
      this.transport.call<Record<string, unknown>>('v1.workspace.diff', {
        workspace_id: workspaceId,
        staged: true,
      }),
      this.transport.call<Record<string, unknown>>('v1.workspace.git.repository', {
        workspace_id: workspaceId,
      }),
    ]);

    const unstagedObj = unstagedRes.status === 'fulfilled' ? unstagedRes.value : {};
    const stagedObj = stagedRes.status === 'fulfilled' ? stagedRes.value : {};
    const repoObj = repoRes.status === 'fulfilled' ? repoRes.value : {};
    const unstaged = mapDiffEntries(unstagedObj, false).filter((f) => !f.isStaged);
    const staged = mapDiffEntries(stagedObj, true);

    const branch = String(
      repoObj?.branch ?? unstagedObj?.branch ?? stagedObj?.branch ?? 'main',
    );
    const headHash = String(repoObj?.head ?? unstagedObj?.head_hash ?? '') || null;
    const branches = Array.isArray(repoObj?.branches)
      ? (repoObj.branches as Array<Record<string, unknown>>)
      : [];
    const curBranch = branches.find((b) => !b.remote && String(b.refname ?? '') === branch);
    const tracking = curBranch?.tracking ? String(curBranch.tracking) : undefined;
    const commits = Array.isArray(repoObj?.history)
      ? (repoObj.history as Array<Record<string, unknown>>).slice(0, 20).map((c) => ({
          oid: String(c.oid ?? '').slice(0, 7),
          author: String(c.author ?? ''),
          time: String(c.time ?? ''),
          subject: String(c.subject ?? ''),
        }))
      : [];

    const totalAdditions = [...staged, ...unstaged].reduce((acc, f) => acc + f.additions, 0);
    const totalDeletions = [...staged, ...unstaged].reduce((acc, f) => acc + f.deletions, 0);

    return {
      branch,
      headHash,
      tracking,
      commits,
      staged,
      unstaged,
      totalAdditions,
      totalDeletions,
      isClean: staged.length === 0 && unstaged.length === 0,
    };
  }

  async loadFileDiff(workspaceId: string, path: string, staged = false): Promise<string> {
    const res = await this.transport.call<{ diff?: string; patch?: string; content?: string }>(
      'v1.workspace.diff.file',
      { workspace_id: workspaceId, path, staged },
    );
    return String(res?.diff ?? res?.patch ?? res?.content ?? 'No diff lines available.');
  }

  async stageFile(workspaceId: string, path: string): Promise<void> {
    await this.transport.call('v1.workspace.git.stage', { workspace_id: workspaceId, path });
  }

  async unstageFile(workspaceId: string, path: string): Promise<void> {
    await this.transport.call('v1.workspace.git.unstage', { workspace_id: workspaceId, path });
  }

  async stageAll(workspaceId: string, paths: string[]): Promise<void> {
    await Promise.all(paths.map((p) => this.stageFile(workspaceId, p)));
  }

  async unstageAll(workspaceId: string, paths: string[]): Promise<void> {
    await Promise.all(paths.map((p) => this.unstageFile(workspaceId, p)));
  }

  async commit(workspaceId: string, message: string): Promise<string> {
    const res = await this.transport.call<{ output?: string }>('v1.workspace.git.commit', {
      workspace_id: workspaceId,
      message: message.trim(),
    });
    return String(res?.output ?? 'Committed');
  }

  async fetchRemote(workspaceId: string, remote = 'origin'): Promise<void> {
    await this.transport.call('v1.workspace.git.fetch', { workspace_id: workspaceId, remote });
  }

  async pullRemote(workspaceId: string, remote = 'origin'): Promise<void> {
    await this.transport.call('v1.workspace.git.pull', { workspace_id: workspaceId, remote });
  }

  async pushRemote(workspaceId: string, remote = 'origin'): Promise<void> {
    await this.transport.call('v1.workspace.git.push', {
      workspace_id: workspaceId,
      remote,
      set_upstream: true,
    });
  }

  async discardFile(workspaceId: string, path: string): Promise<void> {
    await this.transport.call('v1.workspace.git.discard', { workspace_id: workspaceId, path });
  }

  async listFiles(workspaceId: string, relativeDir?: string): Promise<MobileFileEntry[]> {
    const res = await this.transport.call<
      { entries?: Array<Record<string, unknown>>; files?: Array<Record<string, unknown>> } |
      Array<Record<string, unknown>>
    >('v1.workspace.files.tree', {
      workspace_id: workspaceId,
      ...(relativeDir ? { relative_dir: relativeDir } : {}),
      max_depth: 1,
    });
    const list = Array.isArray(res)
      ? res
      : Array.isArray(res?.entries)
        ? res.entries
        : Array.isArray(res?.files)
          ? res.files
          : [];
    return list
      .map((e) => ({
        name: String(e.name ?? String(e.path ?? '').split('/').pop() ?? ''),
        path: String(e.path ?? e.name ?? ''),
        isDir: Boolean(e.is_dir ?? e.isDir ?? (e.type === 'directory' || e.kind === 'dir')),
        size: typeof e.size === 'number' ? e.size : undefined,
      }))
      .sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));
  }

  async searchFiles(workspaceId: string, query: string): Promise<MobileFileSearchMatch[]> {
    const res = await this.transport.call<{
      matches?: Array<Record<string, unknown>>;
    }>('v1.workspace.files.search', {
      workspace_id: workspaceId,
      query,
      max_results: 60,
    });
    const list = Array.isArray(res?.matches) ? res.matches : [];
    return list.map((m) => ({
      path: String(m.path ?? ''),
      line: Number(m.line ?? m.line_number ?? 1),
      text: String(m.text ?? m.snippet ?? ''),
    }));
  }

  async readFile(workspaceId: string, path: string): Promise<string> {
    const res = await this.transport.call<{ content?: string }>('v1.workspace.files.read', {
      workspace_id: workspaceId,
      path,
      max_bytes: 131072,
    });
    return String(res?.content ?? '');
  }

  async writeFile(workspaceId: string, path: string, content: string): Promise<void> {
    await this.transport.call('v1.workspace.files.write', {
      workspace_id: workspaceId,
      path,
      content,
      create_parents: true,
      overwrite: true,
    });
  }

  async createDirectory(workspaceId: string, path: string): Promise<void> {
    await this.transport.call('v1.workspace.files.create_dir', {
      workspace_id: workspaceId,
      path,
    });
  }

  async compareCandidates(workspaceId: string): Promise<Record<string, unknown>> {
    return this.transport.call<Record<string, unknown>>('v1.workspaces.candidates.compare', {
      workspace_id: workspaceId,
    });
  }

  async integrateCandidate(workspaceId: string, candidateId: string): Promise<Record<string, unknown>> {
    return this.transport.call<Record<string, unknown>>('v1.workspaces.integrate', {
      workspace_id: workspaceId,
      candidate_id: candidateId,
    });
  }
}

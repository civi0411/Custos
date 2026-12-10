import { Blocks, FileCode2, FileDiff, GitFork } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { StageContribution } from '@/types/stage';

function inferTargetPath(artifact: { artifactId: string; kind: string; language?: string; structured?: Record<string, any> | null }): string {
  const explicit = artifact.structured?.target_path ?? artifact.structured?.path;
  if (typeof explicit === 'string' && explicit.trim()) return explicit.trim();
  const slug = artifact.artifactId.replace(/[^a-zA-Z0-9._-]+/g, '-');
  const ext =
    artifact.language ||
    (artifact.kind === 'react' ? 'tsx' : artifact.kind === 'html' ? 'html' : artifact.kind === 'mermaid' ? 'mmd' : 'txt');
  return `artifacts/${slug}.${ext}`;
}

export const codingStageContribution: StageContribution = {
  workbenchId: 'coding',
  authorGuidance:
    'Emit coding.component (UI), coding.patch (unified diff), coding.contract (API schema), or coding.diagram (architecture).',
  domains: [
    {
      domain: 'coding.component',
      label: 'UI Component',
      icon: Blocks,
      badge: () => 'UI',
    },
    {
      domain: 'coding.patch',
      label: 'Code Patch',
      icon: FileDiff,
      badge: () => 'Patch',
    },
    {
      domain: 'coding.contract',
      label: 'Interface Contract',
      icon: FileCode2,
      badge: () => 'Contract',
    },
    {
      domain: 'coding.diagram',
      label: 'Architecture Diagram',
      icon: GitFork,
      badge: () => 'Diagram',
    },
  ],
  actions: [
    {
      id: 'apply_to_workspace',
      label: 'Write to Workspace',
      appliesTo: ['coding.component', 'coding.contract', 'react', 'html', 'code', 'svg', 'mermaid'],
      risk: 'confirm',
      summary: (art) => `Write "${art.title}" to ${inferTargetPath(art)} in active workspace`,
      run: async (art, host) => {
        if (!art.workspaceId) {
          host.toast('Select a workspace first before writing files');
          return;
        }
        const path = inferTargetPath(art);
        await daemonClient.writeWorkspaceFile(art.workspaceId, path, art.content, {
          overwrite: true,
          create_parents: true,
        });
        host.toast(`Wrote ${path}`);
        host.openTab('engineering', 'files', {
          url: `custos://file?path=${encodeURIComponent(path)}`,
          title: path.split('/').pop() || path,
          workspaceId: art.workspaceId,
        });
      },
    },
    {
      id: 'steer_coding_agent',
      label: 'Apply via Agent',
      appliesTo: ['coding.patch', 'diff', 'coding.component'],
      risk: 'confirm',
      summary: (art) => `Send "${art.title}" guidance to Coding workspace agent`,
      run: async (art, host) => {
        const prompt = `Review and apply deliverable "${art.title}" (v${art.version}):\n\`\`\`\n${art.content.slice(0, 4000)}\n\`\`\``;
        if (art.workspaceId) {
          await daemonClient.steerWorkspaceAgent(art.workspaceId, prompt);
          host.toast('Sent steer instruction to workspace agent');
        } else {
          host.askAgent(prompt, art.sessionId);
        }
      },
    },
    {
      id: 'create_coding_task',
      label: 'Create Coding Task',
      appliesTo: ['coding.contract', 'coding.diagram', 'mermaid'],
      risk: 'safe',
      summary: (art) => `Create engineering task from "${art.title}"`,
      run: async (art, host) => {
        await host.createTask({
          title: `Implement: ${art.title}`,
          description: art.digest || art.content.slice(0, 1200),
          workspaceId: art.workspaceId,
          packId: 'coding',
        });
      },
    },
  ],
  primaryAction: (art) => (art.domain === 'coding.patch' || art.kind === 'diff' ? 'steer_coding_agent' : 'apply_to_workspace'),
};

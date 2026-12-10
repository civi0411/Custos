import { Code2 } from 'lucide-react';
import type { WorkbenchContribution } from '@/types/workbench';

export const engineeringContribution: WorkbenchContribution = {
  id: 'engineering',
  canonicalId: 'coding',
  label: 'Coding',
  icon: Code2,
  shortcut: '⌥2',
  builtin: false,
  color: 'var(--wb-engineering)',
  description: 'Autonomous software engineering, Git worktrees, tests, and AST codebase intelligence.',
  supportedTabTypes: [
    'files',
    'changes',
    'evidence',
    'agents',
    'terminal',
    'browser',
    'emulator',
  ],
  panes: [
    { id: 'files', title: 'Files & Changes', position: 'main', defaultWidth: 'full' },
    { id: 'terminal', title: 'Terminal', position: 'bottom', defaultWidth: 'full' },
    { id: 'agents', title: 'Agents & Harnesses', position: 'main', defaultWidth: 'full' },
    { id: 'evidence', title: 'Evidence & Reviews', position: 'main', defaultWidth: 'full' },
    { id: 'browser', title: 'Browser Preview', position: 'main', defaultWidth: 'half' },
    { id: 'emulator', title: 'Phone Simulator', position: 'side', defaultWidth: 'third' },
  ],
  loadStage: () => import('./stage').then((m) => m.codingStageContribution),
};

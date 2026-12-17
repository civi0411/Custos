import { Sparkles } from 'lucide-react';
import type { WorkbenchContribution } from '@/types/workbench';

export const copilotContribution: WorkbenchContribution = {
  id: 'copilot',
  canonicalId: 'assistant',
  label: 'Copilot',
  icon: Sparkles,
  shortcut: '⌥1',
  builtin: true,
  color: 'var(--wb-copilot)',
  description: 'Personal agenda triage, communication drafting, and revocable grant automation.',
  supportedTabTypes: ['drafts', 'outbox', 'automations'],
  panes: [
    { id: 'conversation', title: 'Conversation', position: 'main', defaultWidth: 'full' },
    { id: 'drafts', title: 'Drafts', position: 'side', defaultWidth: 'third' },
    { id: 'outbox', title: 'Outbox', position: 'side', defaultWidth: 'third' },
    { id: 'automations', title: 'Automations', position: 'side', defaultWidth: 'third' },
  ],
  loadStage: () => import('./stage').then((m) => m.assistantStageContribution),
};

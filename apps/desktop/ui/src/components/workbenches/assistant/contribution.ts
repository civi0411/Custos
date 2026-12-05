import { Bot } from 'lucide-react';
import type { WorkbenchContribution } from '@/types/workbench';

export const copilotContribution: WorkbenchContribution = {
  id: 'copilot',
  canonicalId: 'assistant',
  label: 'Copilot',
  icon: Bot,
  shortcut: '⌥1',
  builtin: true,
  color: 'var(--wb-copilot)',
  description: 'Personal agenda triage, communication drafting, and revocable grant automation.',
  supportedTabTypes: ['drafts', 'outbox', 'automations', 'connections'],
  panes: [
    { id: 'conversation', title: 'Conversation', position: 'main', defaultWidth: 'full' },
    { id: 'drafts', title: 'Drafts', position: 'side', defaultWidth: 'third' },
    { id: 'outbox', title: 'Outbox', position: 'side', defaultWidth: 'third' },
    { id: 'automations', title: 'Automations', position: 'side', defaultWidth: 'third' },
    { id: 'connections', title: 'Connectors', position: 'side', defaultWidth: 'third' },
  ],
};

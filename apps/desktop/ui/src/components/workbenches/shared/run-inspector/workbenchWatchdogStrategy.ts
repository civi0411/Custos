/**
 * Workbench lens presentation strategies for execution telemetry & watchdog alerts.
 */

export interface WorkbenchSupervisionDescriptor {
  id: string;
  name: string;
  accentClass: string;
  badgeClass: string;
  description: string;
  expectedRootAgent: string;
  remedyHints: Record<string, string>;
}

export const WORKBENCH_SUPERVISION_STRATEGIES: Record<string, WorkbenchSupervisionDescriptor> = {
  coding: {
    id: 'coding',
    name: 'Coding',
    accentClass: 'text-task-done border-task-done/40 bg-task-done/10',
    badgeClass: 'bg-task-done/15 text-task-done border border-task-done/30',
    description: 'Software engineering: fast loop detection & compiler stall tolerance',
    expectedRootAgent: 'coding-agent',
    remedyHints: {
      repeated_tool: 'Inspect file edit cycle or terminal test runner commands.',
      possible_loop: 'Break oscillation between search and edit by supplying more context.',
      repeated_error: 'Check compilation errors or permission barriers in the worktree.',
      long_running: 'Consider cancelling hung background test suites or build tasks.',
      no_activity: 'Check if the language server or CLI process is blocked on stdin.',
    },
  },
  research: {
    id: 'research',
    name: 'Research',
    accentClass: 'text-research border-research/40 bg-research/10',
    badgeClass: 'bg-research/15 text-research border border-research/30',
    description: 'Scientific research: allows extended notebook executions and literature sweeps',
    expectedRootAgent: 'research-agent',
    remedyHints: {
      repeated_tool: 'Check literature API rate limits or notebook cell retry loops.',
      possible_loop: 'Refine citation search queries to avoid cyclical bibliometric crawling.',
      repeated_error: 'Validate dataset paths and Python environment package versions.',
      long_running: 'Large dataset transformation in progress; monitor memory and disk.',
      no_activity: 'Notebook kernel may be waiting on remote GPU cluster or query API.',
    },
  },
  assistant: {
    id: 'assistant',
    name: 'Copilot',
    accentClass: 'text-task-blocked border-task-blocked/40 bg-task-blocked/10',
    badgeClass: 'bg-task-blocked/15 text-task-blocked border border-task-blocked/30',
    description: 'Copilot / Assistant: suspends stall alarms during human-in-the-loop approvals',
    expectedRootAgent: 'assistant-agent',
    remedyHints: {
      repeated_tool: 'Verify draft generation parameters or messaging tool arguments.',
      possible_loop: 'Human clarification needed to break agent conversational loop.',
      repeated_error: 'Check integration tokens and outbound credential access.',
      long_running: 'Run is likely waiting for human review in the Outbox.',
      no_activity: 'Session is waiting for user input in the chat pane.',
    },
  },
  quant: {
    id: 'quant',
    name: 'Quant',
    accentClass: 'text-task-active border-task-active/40 bg-task-active/10',
    badgeClass: 'bg-task-active/15 text-task-active border border-task-active/30',
    description: 'Quantitative finance: long backtest tolerance with strict repeated-error alerting',
    expectedRootAgent: 'quant-agent',
    remedyHints: {
      repeated_tool: 'Ensure market data fetcher is not hammering closed exchanges.',
      possible_loop: 'Check portfolio weight optimization convergence parameters.',
      repeated_error: 'Verify ticker symbols and historical pricing data integrity.',
      long_running: 'Backtest simulation in progress across historical bars.',
      no_activity: 'Simulation engine calculating risk matrix.',
    },
  },
};

export function resolveWorkbenchStrategy(id?: string | null): WorkbenchSupervisionDescriptor {
  const norm = (id || 'coding').toLowerCase();
  return (
    WORKBENCH_SUPERVISION_STRATEGIES[norm] || {
      id: norm,
      name: norm.toUpperCase(),
      accentClass: 'text-fg-muted border-border-emphasis bg-surface-2',
      badgeClass: 'bg-surface-3 text-fg-muted border border-border-emphasis',
      description: 'Default execution supervision profile',
      expectedRootAgent: 'agent',
      remedyHints: {},
    }
  );
}


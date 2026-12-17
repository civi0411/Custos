import React, { useState } from 'react';
import {
  FileCode,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  ExternalLink,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  ShieldQuestion,
  HelpCircle,
  Bot,
  Send,
} from 'lucide-react';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import {
  ActionGenericToolCard,
  ActionLiteratureCard,
  ActionTerminalCard,
} from './ActionCardFallbackSections';

export interface AgentActivity {
  kind: string;
  payload: Record<string, any>;
}

export interface AgentActionCardProps {
  activity: AgentActivity;
  mode?: import('@/types/workbench').ActiveWorkbench;
  onOpenTab?: (id: OrcaTabId, customUrl?: string, customTitle?: string) => void;
  onApproveAction?: (actionId: string) => Promise<void> | void;
  onRejectAction?: (actionId: string) => Promise<void> | void;
  onHandoffToCoding?: (claimId: string, statement: string) => void;
  onSendAnswer?: (answer: string) => void;
  isLive?: boolean;
  borderless?: boolean;
}

export const AgentActionCard: React.FC<AgentActionCardProps> = ({
  activity,
  mode,
  onOpenTab,
  onApproveAction,
  onRejectAction,
  onHandoffToCoding,
  onSendAnswer,
  isLive = false,
  borderless = false,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [approvalState, setApprovalState] = useState<'pending' | 'submitting' | 'approved' | 'rejected'>('pending');

  // State for interactive AskUserQuestion (keyed by question index)
  const [answersByQ, setAnswersByQ] = useState<Record<number, { selected: number[]; custom: string }>>({});
  const [hasAnswered, setHasAnswered] = useState(false);

  const { kind, payload } = activity;
  const isInput = kind === 'tool_input';
  const isOutput = kind === 'tool_output';
  const isReasoning = kind === 'reasoning_summary' || kind === 'thinking';

  // Normalize parameters: tool parameters may be at root or under payload.input
  const inputObj = typeof payload?.input === 'object' && payload?.input !== null ? payload.input : {};
  const params = { ...(payload || {}), ...inputObj };

  const isApproval = kind === 'approval_request' || kind === 'waiting_approval' || Boolean(params.approval_id);
  const isHandoff = kind === 'handoff_proposal' || kind === 'claim' || Boolean(params.claim_id);

  const toolName = String(params.name || params.tool || params.command || '').toLowerCase();
  const isQuestion =
    toolName === 'askuserquestion' ||
    toolName === 'ask_user_question' ||
    kind === 'question' ||
    Boolean(params.questions) ||
    Boolean(params.question && params.options);

  const isSubagent =
    kind.includes('subagent') ||
    toolName.includes('subagent') ||
    toolName === 'delegate_task' ||
    Boolean(params.subagent_id || params.subagents);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // 1. REASONING / THINKING CARD
  if (isReasoning) {
    const summary = payload.summary || payload.text || 'Deliberating agent strategy...';
    return (
      <div className="my-2 rounded-lg border border-border-default/60 bg-surface-1/70 overflow-hidden text-xs transition">
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          className="w-full flex items-center justify-between px-3 py-2 text-fg-muted hover:text-fg-editor hover:bg-surface-2/50 transition cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className={`w-3.5 h-3.5 text-task-blocked shrink-0 ${isLive ? 'animate-pulse' : ''}`} />
            <span className="font-medium text-fg-editor text-[11px] uppercase tracking-wider">Reasoning</span>
            <span className="truncate text-fg-subtle text-[11px] max-w-sm">{String(summary).slice(0, 70)}...</span>
          </div>
          {isExpanded ? <ChevronDown className="w-3.5 h-3.5 text-fg-muted" /> : <ChevronRight className="w-3.5 h-3.5 text-fg-muted" />}
        </button>
        {isExpanded && (
          <div className="px-3 pb-3 pt-1 border-t border-border-muted/50 text-[12px] text-fg-muted leading-relaxed font-sans whitespace-pre-wrap">
            {String(summary)}
          </div>
        )}
      </div>
    );
  }

  // 2. APPROVAL GATE CARD (Orca NativeChatApprovalCard parity)
  if (isApproval) {
    const actionId =
      params.request_id ||
      payload.request_id ||
      params.approval_id ||
      payload.approval_id ||
      payload.id ||
      payload.permit_id ||
      'action';
    const actionTitle = payload.title || payload.action || 'Permission Request';
    const actionDesc = payload.description || payload.reason || 'Agent requests permission to proceed with this action.';

    return (
      <div className={borderless ? 'p-1 text-xs' : 'my-2.5 rounded-lg border border-task-blocked/40 bg-task-blocked/5 p-3 text-xs shadow-xs'}>
        <div className="flex items-start gap-2.5">
          <ShieldQuestion className="w-4 h-4 text-task-blocked shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-fg-editor text-[12px]">{actionTitle}</div>
            <p className="text-[11px] text-fg-muted mt-0.5 leading-relaxed">{actionDesc}</p>
            {approvalState === 'approved' || approvalState === 'rejected' ? (
              <div className={`mt-2 inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-medium ${
                approvalState === 'approved' ? 'bg-task-active/15 text-task-active' : 'bg-task-failed/15 text-task-failed'
              }`}>
                <Check className="size-3" />
                {approvalState === 'approved' ? 'Approved' : 'Rejected'}
              </div>
            ) : (
              <div className="flex items-center gap-2 mt-2.5">
                {onApproveAction && (
                  <button
                    type="button"
                    disabled={approvalState === 'submitting'}
                    onClick={async () => {
                      setApprovalState('submitting');
                      try {
                        await onApproveAction(actionId);
                        setApprovalState('approved');
                      } catch {
                        setApprovalState('pending');
                      }
                    }}
                    className="px-2.5 py-1 rounded bg-task-active hover:opacity-90 text-on-accent font-medium text-[11px] transition shadow-xs disabled:opacity-40 cursor-pointer"
                  >
                    Approve & Run
                  </button>
                )}
                {onRejectAction && (
                  <button
                    type="button"
                    disabled={approvalState === 'submitting'}
                    onClick={async () => {
                      setApprovalState('submitting');
                      try {
                        await onRejectAction(actionId);
                        setApprovalState('rejected');
                      } catch {
                        setApprovalState('pending');
                      }
                    }}
                    className="px-2.5 py-1 rounded bg-surface-2 hover:bg-surface-3 text-fg-editor text-[11px] border border-border-default transition disabled:opacity-40 cursor-pointer"
                  >
                    Reject
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 3. INTERACTIVE QUESTION CARD (Orca NativeChatQuestionCard parity)
  if (isQuestion && hasAnswered) {
    return (
      <div className="my-2 rounded-lg border border-border-subtle bg-surface-2/40 px-3 py-2 text-[11px] text-fg-muted flex items-center gap-2">
        <Check className="w-3.5 h-3.5 text-task-active shrink-0" />
        <span className="truncate">Response submitted to agent.</span>
      </div>
    );
  }
  if (isQuestion && !hasAnswered) {
    const questionsList = Array.isArray(params.questions)
      ? params.questions
      : [
          {
            question: params.question || params.prompt || 'Please clarify your requirement:',
            header: params.header,
            multiSelect: Boolean(params.multiSelect || params.multiple),
            options: params.options || [],
          },
        ];

    const normalizeOpts = (raw: any[]) =>
      (raw || []).map((opt: any) => (typeof opt === 'string' ? { label: opt } : opt));

    const toggleOption = (qIdx: number, idx: number, multi: boolean) => {
      setAnswersByQ((prev) => {
        const cur = prev[qIdx] || { selected: [], custom: '' };
        const nextSel = multi
          ? cur.selected.includes(idx)
            ? cur.selected.filter((i) => i !== idx)
            : [...cur.selected, idx]
          : [idx];
        return { ...prev, [qIdx]: { ...cur, selected: nextSel } };
      });
    };

    const setCustomFor = (qIdx: number, val: string) => {
      setAnswersByQ((prev) => {
        const cur = prev[qIdx] || { selected: [], custom: '' };
        return { ...prev, [qIdx]: { ...cur, custom: val } };
      });
    };

    const anyAnswered = questionsList.some((_: any, qIdx: number) => {
      const a = answersByQ[qIdx];
      return Boolean(a && (a.selected.length > 0 || a.custom.trim()));
    });

    const handleSubmitAnswer = () => {
      const parts = questionsList
        .map((q: any, qIdx: number) => {
          const a = answersByQ[qIdx];
          if (!a) return '';
          const opts = normalizeOpts(q.options || []);
          const picked = a.selected.map((i) => opts[i]?.label).filter(Boolean);
          if (a.custom.trim()) picked.push(a.custom.trim());
          if (picked.length === 0) return '';
          return questionsList.length > 1
            ? `${q.header || q.question || `Q${qIdx + 1}`}: ${picked.join(', ')}`
            : picked.join(', ');
        })
        .filter(Boolean);
      const answerStr = parts.join('\n');
      if (answerStr && onSendAnswer) {
        onSendAnswer(answerStr);
        setHasAnswered(true);
      }
    };

    return (
      <div className={borderless ? 'p-1 text-xs' : 'my-3 rounded-lg border border-primary/40 bg-surface-1 p-3.5 text-xs shadow-md'}>
        <div className="space-y-4">
          {questionsList.map((q: any, qIdx: number) => {
            const qText = q.question || 'Action needed';
            const opts = normalizeOpts(q.options || []);
            const multi = Boolean(q.multiSelect || q.multiple);
            const cur = answersByQ[qIdx] || { selected: [], custom: '' };
            return (
              <div key={qIdx} className={qIdx > 0 ? 'pt-3 border-t border-border-muted/40' : ''}>
                <div className="flex items-start gap-2.5 mb-2.5">
                  <HelpCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-fg-editor text-[13px] leading-snug">
                      {questionsList.length > 1 ? `${qIdx + 1}. ` : ''}
                      {qText}
                    </div>
                    {q.header && <div className="text-[11px] text-fg-subtle mt-0.5">{q.header}</div>}
                  </div>
                </div>

                {opts.length > 0 && (
                  <div className="space-y-1.5 mb-2.5">
                    {opts.map((opt, idx) => {
                      const isSelected = cur.selected.includes(idx);
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => toggleOption(qIdx, idx, multi)}
                          className={`w-full flex items-start gap-2.5 p-2 rounded-md text-left transition border cursor-pointer ${
                            isSelected
                              ? 'bg-primary/10 border-primary text-fg-editor shadow-xs'
                              : 'bg-surface-2/60 border-border-default/60 text-fg-muted hover:bg-surface-2 hover:text-fg-editor'
                          }`}
                        >
                          <div
                            className={`w-3.5 h-3.5 rounded mt-0.5 flex items-center justify-center border text-[9px] shrink-0 ${
                              isSelected ? 'bg-primary border-primary text-fg-editor' : 'border-border-default bg-surface-1'
                            }`}
                          >
                            {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-[12px]">{opt.label}</div>
                            {opt.description && (
                              <div className="text-[10px] text-fg-subtle mt-0.5 leading-normal">{opt.description}</div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                <input
                  type="text"
                  value={cur.custom}
                  onChange={(e) => setCustomFor(qIdx, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && anyAnswered) handleSubmitAnswer();
                  }}
                  placeholder="Type custom answer or additional notes..."
                  className="w-full bg-surface-2 px-2.5 py-1.5 rounded border border-border-default text-fg-editor placeholder-fg-subtle text-[11px] outline-none focus:border-primary"
                />
              </div>
            );
          })}
        </div>

        <div className="flex justify-end pt-2.5 mt-2.5 border-t border-border-muted/50">
          <button
            type="button"
            onClick={handleSubmitAnswer}
            disabled={!anyAnswered}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-primary hover:bg-primary/90 text-fg-editor font-medium text-[11px] disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer shadow-xs"
          >
            <span>Submit</span>
            <Send className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  }

  // 4. SUBAGENT DELEGATION RUN CARD (Orca NativeChatSubagentRun parity)
  if (isSubagent) {
    const subagentName =
      payload.subagent_name || payload.name || payload.agent || payload.subagent_id || 'Subagent Worker';
    const subagentState = payload.state || payload.status || 'running';
    const instruction = payload.instruction || payload.task || payload.description || 'Delegated task';
    const steps = payload.steps || payload.activities || [];
    const isDone = subagentState === 'done' || subagentState === 'completed';
    const isWorking = subagentState === 'working' || subagentState === 'running';
    const isFailed = subagentState === 'failed' || subagentState === 'error';

    return (
      <div className="my-2.5 rounded-lg border border-border-default bg-surface-1 overflow-hidden text-xs shadow-xs">
        <div className="flex items-center justify-between px-3 py-2 bg-surface-2/60 border-b border-border-muted">
          <div className="flex items-center gap-2 min-w-0">
            <Bot className="w-3.5 h-3.5 text-research shrink-0" />
            <span className="font-mono text-fg-editor font-semibold text-[11px] truncate">
              {subagentName}
            </span>
            <span
              className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded font-sans font-medium ${
                isDone
                  ? 'bg-task-active/10 text-task-active'
                  : isWorking
                  ? 'bg-research/10 text-research'
                  : isFailed
                  ? 'bg-task-failed/10 text-task-failed'
                  : 'bg-surface-3 text-fg-muted'
              }`}
            >
              {isWorking && <span className="w-1.5 h-1.5 rounded-full bg-research animate-pulse" />}
              {isDone && <CheckCircle2 className="w-2.5 h-2.5" />}
              {isFailed && <AlertTriangle className="w-2.5 h-2.5" />}
              <span>{subagentState}</span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="p-1 rounded text-fg-muted hover:text-fg-editor hover:bg-surface-3 transition"
          >
            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="px-3 py-2 text-fg-muted text-[11px] leading-relaxed">
          {instruction}
        </div>

        {isExpanded && steps.length > 0 && (
          <div className="px-3 pb-2.5 pt-1 border-t border-border-muted/50 space-y-1 font-mono text-[10px] text-fg-subtle">
            {steps.map((st: any, i: number) => (
              <div key={i} className="flex items-center gap-2">
                <span className="text-border-default">›</span>
                <span className="truncate">{typeof st === 'string' ? st : JSON.stringify(st)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // 5. RESEARCH HANDOFF TO CODING CARD
  if (isHandoff && payload.claim_id) {
    const claimId = String(payload.claim_id);
    const statement = String(payload.statement || payload.title || 'Verified Claim');

    return (
      <div className="my-2.5 rounded-lg border border-research/30 bg-research/5 p-3 text-xs shadow-xs flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <ShieldCheck className="w-4 h-4 text-research shrink-0" />
          <div className="min-w-0">
            <div className="font-semibold text-fg-editor text-[12px] truncate">{statement}</div>
            <div className="text-[10px] text-fg-muted">Evidence verified and ready for engineering implementation</div>
          </div>
        </div>
        {onHandoffToCoding && (
          <button
            type="button"
            onClick={() => onHandoffToCoding(claimId, statement)}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-research hover:opacity-90 text-on-accent text-[11px] font-medium transition shrink-0 ml-3 cursor-pointer shadow-xs"
          >
            <span>Handoff to Coding</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        )}
      </div>
    );
  }

  // 6. FILE MODIFICATION & DIFF CARD (strictly mutating tools — never read_file/list_dir)
  const isFileChange =
    toolName === 'file_change' ||
    toolName === 'edit' ||
    toolName === 'edit_file' ||
    toolName === 'write' ||
    toolName === 'write_file' ||
    toolName === 'multiedit' ||
    toolName === 'apply_patch' ||
    Boolean(params.changes || params.diff);

  if (isFileChange && (params.changes || params.path || params.filePath || params.file_path || params.diff)) {
    const filePath = String(params.path || params.filePath || params.file_path || params.file || 'Modified File');
    const fileName = filePath.split(/[\\/]/).pop() || filePath;
    const diffText = String(params.changes || params.diff || params.content || '');

    return (
      <div className="my-2 rounded-lg border border-border-default bg-surface-1 overflow-hidden text-xs shadow-xs">
        <div className="flex items-center justify-between px-3 py-2 bg-surface-2/60 border-b border-border-muted">
          <div className="flex items-center gap-2 min-w-0">
            <FileCode className="w-3.5 h-3.5 text-task-done shrink-0" />
            <span className="font-mono text-fg-editor font-medium text-[12px] truncate" title={filePath}>
              {fileName}
            </span>
            <span className="text-[10px] text-fg-muted truncate max-w-[150px] hidden sm:inline" title={filePath}>
              {filePath}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenTab && (
              <button
                type="button"
                onClick={() =>
                  onOpenTab(
                    'files',
                    filePath ? `custos://diff?path=${encodeURIComponent(filePath)}` : undefined,
                    filePath || 'Files'
                  )
                }
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-surface-3 hover:bg-surface-0 text-fg-editor text-[10px] border border-border-default transition cursor-pointer"
                title="Inspect in Files & Changes tab"
              >
                <ExternalLink className="w-2.5 h-2.5 text-task-done" />
                <span>View Diff</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsExpanded(!isExpanded)}
              className="p-1 rounded text-fg-muted hover:text-fg-editor hover:bg-surface-3 transition"
            >
              {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {isExpanded && diffText && (
          <div className="relative font-mono text-[11px] p-2 bg-canvas overflow-x-auto max-h-60 leading-relaxed border-t border-border-muted">
            <button
              type="button"
              onClick={() => copyToClipboard(diffText)}
              className="absolute top-2 right-2 p-1 rounded bg-surface-2 hover:bg-surface-3 text-fg-muted hover:text-fg-editor border border-border-default transition"
              title="Copy diff"
            >
              {copied ? <Check className="w-3 h-3 text-task-active" /> : <Copy className="w-3 h-3" />}
            </button>
            <pre className="whitespace-pre-wrap break-words">
              {diffText.split('\n').map((line, idx) => {
                const isAdd = line.startsWith('+');
                const isDel = line.startsWith('-');
                return (
                  <div
                    key={idx}
                    className={`px-1 rounded-xs ${
                      isAdd
                        ? 'bg-task-active/10 text-task-active'
                        : isDel
                        ? 'bg-task-failed/10 text-task-failed'
                        : 'text-fg-muted'
                    }`}
                  >
                    {line}
                  </div>
                );
              })}
            </pre>
          </div>
        )}
      </div>
    );
  }

  // 7. TERMINAL / COMMAND EXECUTION CARD
  const isCommand =
    toolName === 'command_execution' ||
    toolName === 'bash' ||
    toolName === 'exec' ||
    toolName === 'terminal' ||
    toolName === 'shell_exec' ||
    Boolean(params.command || params.cmd);

  if (isCommand) {
    return (
      <ActionTerminalCard
        cmd={String(params.command || params.cmd || params.name || '')}
        output={String(params.output || params.stdout || params.aggregated_output || '')}
        exitCode={params.exit_code ?? params.exitCode}
        isExpanded={isExpanded}
        onToggleExpand={() => setIsExpanded(!isExpanded)}
        copied={copied}
        onCopy={copyToClipboard}
      />
    );
  }

  // 8. WEB / LITERATURE DISCOVERY SEARCH CARD
  const isSearch =
    toolName === 'web_search' ||
    toolName === 'search' ||
    toolName.includes('pubmed') ||
    toolName.includes('arxiv') ||
    Boolean(params.query || params.search_term);

  if (isSearch) {
    return (
      <ActionLiteratureCard
        query={String(params.query || params.keyword || params.name || params.search_term || '')}
        resultsCount={params.results_count ?? params.count ?? (Array.isArray(params.output) ? params.output.length : undefined)}
        isResearch={mode === 'research' || toolName.includes('pubmed') || toolName.includes('arxiv')}
        onOpenTab={onOpenTab}
      />
    );
  }

  // 9. GENERIC STRUCTURED TOOL CARD
  return (
    <ActionGenericToolCard
      label={payload.name || kind}
      badgeLabel={isInput ? 'call' : isOutput ? 'result' : kind}
      payload={payload}
      isExpanded={isExpanded}
      onToggleExpand={() => setIsExpanded(!isExpanded)}
    />
  );
};

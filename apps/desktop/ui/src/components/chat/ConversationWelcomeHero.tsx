import React from 'react';
import { AlertCircle, Settings2 } from 'lucide-react';
import { WorkbenchOwlIcon } from '@/components/workbenches/WorkbenchMascotIcon';
import type { Session, ChatMessage } from '@/types';
import type { ActiveWorkbench } from '@/types/workbench';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { CopilotLiveDesk } from './CopilotLiveDesk';
import { PlanPreviewCard, type PlanPreviewData } from './PlanPreviewCard';
import { UnifiedComposer, type AutonomyTier } from './UnifiedComposer';

interface ConversationWelcomeHeroProps {
  mode: ActiveWorkbench;
  session: Partial<Session> & { id: string; title: string; messages: ChatMessage[] };
  liveMessage: ChatMessage | undefined;
  llmConfigured: boolean | null;
  openSetup: (tab?: string) => void;
  selectedModel: string;
  inputText: string;
  setInputText: (v: string) => void;
  attachedFiles: File[];
  onRemoveFile: (index: number) => void;
  isPlusMenuOpen: boolean;
  setIsPlusMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onTriggerFileInput: () => void;
  openSkills: () => void;
  openPlugins: () => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onSelectModel: (id: string, accountId?: string, effort?: string) => void;
  isSubmitting: boolean;
  onSend: (overrideText?: string) => void;
  onSteer: () => void;
  onStopClick: (runId: string) => void;
  autonomyTier: AutonomyTier;
  onChangeAutonomyTier: (tier: AutonomyTier) => void;
  planPreview: PlanPreviewData | null;
  setPlanPreview: (plan: PlanPreviewData | null) => void;
  openWorkbenchSafely: (lens: 'engineering' | 'research' | 'quant') => boolean | void;
  onOpenTab?: (id: OrcaTabId, url?: string, title?: string, targetPane?: 'primary' | 'split', targetWorkspaceId?: string) => void;
}

export const ConversationWelcomeHero: React.FC<ConversationWelcomeHeroProps> = ({
  mode,
  session,
  liveMessage,
  llmConfigured,
  openSetup,
  selectedModel,
  inputText,
  setInputText,
  attachedFiles,
  onRemoveFile,
  isPlusMenuOpen,
  setIsPlusMenuOpen,
  onTriggerFileInput,
  openSkills,
  openPlugins,
  textareaRef,
  onSelectModel,
  isSubmitting,
  onSend,
  onSteer,
  onStopClick,
  autonomyTier,
  onChangeAutonomyTier,
  planPreview,
  setPlanPreview,
  openWorkbenchSafely,
  onOpenTab,
}) => {
  const hero = mode === 'research'
    ? { title: 'Explore a study', copy: 'Review papers, check claims, or run a notebook experiment.' }
    : mode === 'quant'
      ? { title: 'Test a strategy', copy: 'Explore alpha ideas, inspect tearsheets, and check risk.' }
      : mode === 'copilot'
        ? { title: 'What can we work on?', copy: 'Ask a question, draft a note, or plan your next task.' }
        : { title: 'Ready to build', copy: 'Ask about this codebase, plan a change, or start a coding task.' };

  return (
    <div className="conversation-welcome flex flex-col items-center justify-center min-h-full py-6 max-w-2xl mx-auto px-4 select-none">
      <div className="mb-3 flex items-center justify-center">
        <WorkbenchOwlIcon workbench={mode} className="size-16 drop-shadow-sm" />
      </div>
      <h2 className="text-[22px] font-semibold text-fg-editor tracking-tight mb-1.5">{hero.title}</h2>
      <p className="text-[12.5px] text-fg-muted text-center max-w-md mb-6 leading-relaxed">{hero.copy}</p>

      {llmConfigured === false && (
        <div className="w-full mb-4 flex items-center justify-between gap-3 rounded-xl border border-task-blocked/25 bg-task-blocked/8 px-3.5 py-2.5 text-xs text-task-blocked">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="size-4 shrink-0 text-task-blocked" />
            <span className="truncate">No AI provider connected yet. Configure Cloud AI or a Local Model first.</span>
          </div>
          <button
            type="button"
            onClick={() => openSetup('models')}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-md bg-task-blocked/20 hover:bg-task-blocked/30 border border-task-blocked/30 px-2.5 py-1 text-[11px] font-medium text-task-blocked transition cursor-pointer"
          >
            <Settings2 className="size-3" />
            Configure AI
          </button>
        </div>
      )}

      <UnifiedComposer
        variant="welcome"
        mode={mode}
        session={session}
        liveMessage={liveMessage}
        selectedModel={selectedModel}
        inputText={inputText}
        setInputText={setInputText}
        attachedFiles={attachedFiles}
        onRemoveFile={onRemoveFile}
        isPlusMenuOpen={isPlusMenuOpen}
        setIsPlusMenuOpen={setIsPlusMenuOpen}
        onTriggerFileInput={onTriggerFileInput}
        onOpenSkills={openSkills}
        onOpenPlugins={openPlugins}
        textareaRef={textareaRef}
        onSelectModel={onSelectModel}
        isSubmitting={isSubmitting}
        onSend={() => onSend()}
        onSteer={onSteer}
        onStopClick={onStopClick}
        autonomyTier={autonomyTier}
        onChangeAutonomyTier={onChangeAutonomyTier}
      />

      {planPreview && (
        <div className="w-full mt-3">
          <PlanPreviewCard
            plan={planPreview}
            onExecute={(goal) => {
              setPlanPreview(null);
              onSend(goal);
            }}
            onOpenWorkbench={(lens) => {
              setPlanPreview(null);
              openWorkbenchSafely(lens);
            }}
            onDismiss={() => setPlanPreview(null)}
          />
        </div>
      )}

      {mode === 'copilot' && (
        <CopilotLiveDesk
          onOpenTab={onOpenTab}
          onFocusComposer={() => textareaRef.current?.focus()}
          onPrefillPrompt={(text) => {
            if (!inputText.trim()) setInputText(text);
          }}
        />
      )}
    </div>
  );
};

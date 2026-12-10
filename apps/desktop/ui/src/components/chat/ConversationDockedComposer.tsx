import React from 'react';
import { ArrowDown } from 'lucide-react';
import type { ChatMessage, Session } from '@/types';
import type { ActiveWorkbench } from '@/types/workbench';
import { UnifiedComposer, type AutonomyTier } from './UnifiedComposer';
import type { QueuedPromptItem } from './PromptQueueStack';

interface ConversationDockedComposerProps {
  mode: ActiveWorkbench;
  session: Session;
  liveMessage?: ChatMessage;
  selectedModel?: string;
  inputText: string;
  setInputText: (value: string) => void;
  attachedFiles: File[];
  onRemoveFile: (index: number) => void;
  isPlusMenuOpen: boolean;
  setIsPlusMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onTriggerFileInput: () => void;
  onOpenSkills: () => void;
  onOpenPlugins: () => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onSelectModel: (modelId: string, effort?: string, accountId?: string) => void;
  isSubmitting: boolean;
  onSend: () => void;
  onSteer: () => void;
  onStopClick: (runId: string) => void;
  autonomyTier?: AutonomyTier;
  onChangeAutonomyTier?: (tier: AutonomyTier) => void;
  showJumpToLatest?: boolean;
  onJumpToLatest?: () => void;
  queuedPrompts?: QueuedPromptItem[];
  onEnqueuePrompt?: (text: string) => void;
  onEditQueuedPrompt?: (id: string) => void;
  onDropQueuedPrompt?: (id: string) => void;
}

export const ConversationDockedComposer: React.FC<ConversationDockedComposerProps> = ({
  autonomyTier = 'balanced',
  onChangeAutonomyTier = () => {},
  showJumpToLatest,
  onJumpToLatest,
  ...rest
}) => (
  <div className="relative shrink-0">
    {showJumpToLatest && onJumpToLatest && (
      <button
        type="button"
        onClick={onJumpToLatest}
        className="absolute -top-10 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1 rounded-full border border-border-default bg-surface-1/95 px-3 py-1 text-[11px] font-medium text-fg-editor shadow-lg hover:bg-surface-2 cursor-pointer transition"
      >
        <ArrowDown className="size-3" /> Latest
      </button>
    )}
    <UnifiedComposer
      variant="docked"
      autonomyTier={autonomyTier}
      onChangeAutonomyTier={onChangeAutonomyTier}
      {...rest}
    />
  </div>
);

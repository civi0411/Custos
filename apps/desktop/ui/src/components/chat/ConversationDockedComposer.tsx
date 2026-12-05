import React from 'react';
import type { ChatMessage, Session } from '@/types';
import type { ActiveWorkbench } from '@/types/workbench';
import { UnifiedComposer, type AutonomyTier } from './UnifiedComposer';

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
}

export const ConversationDockedComposer: React.FC<ConversationDockedComposerProps> = ({
  autonomyTier = 'balanced',
  onChangeAutonomyTier = () => {},
  ...rest
}) => (
  <UnifiedComposer
    variant="docked"
    autonomyTier={autonomyTier}
    onChangeAutonomyTier={onChangeAutonomyTier}
    {...rest}
  />
);

import React from 'react';
import type {
  LoadedModelInstance,
  LocalHardwareProfile,
  LocalModelDescriptor,
  LocalModelLoadProfile,
  LocalModelPreflightResponse,
} from '@/types/domain';
import type { LMStudioModelItem } from './types';
import { GgufModelCard } from './GgufModelCard';
import { LMStudioModelCard } from './LMStudioModelCard';

interface LocalModelsListSectionProps {
  filterTab: 'all' | 'loaded' | 'gguf' | 'lmstudio';
  ggufModels: LocalModelDescriptor[];
  lmsModels: LMStudioModelItem[];
  instances: LoadedModelInstance[];
  hardware: LocalHardwareProfile | null;
  operatingModelPath: string | null;
  activeConfigPath: string | null;
  modelLoadErrors: Record<string, string>;
  verifyingPath: string | null;
  isModelActive: (modelId: string) => boolean;
  onSetActive: (modelId: string, modelName: string) => void;
  onToggleConfig: (filePath: string) => void;
  onDirectLoad: (model: LocalModelDescriptor) => void;
  onUnload: (filePath: string, modelName?: string) => void;
  onVerify: (filePath: string) => void;
  editingProfile: LocalModelLoadProfile | null;
  setEditingProfile: React.Dispatch<React.SetStateAction<LocalModelLoadProfile | null>>;
  profileEstimate: LocalModelPreflightResponse | null;
  estimatingProfile: boolean;
  onEstimateProfile: () => void;
  onSaveProfileOnly: () => void;
  onSaveAndLoadProfile: () => void;
  savingProfile: boolean;
}

const EMPTY_BY_FILTER: Record<'all' | 'loaded' | 'gguf' | 'lmstudio', string> = {
  all: 'No local models detected. Start a local server or add a GGUF folder above.',
  loaded: 'No local models are currently loaded in memory.',
  gguf: 'No GGUF models found in your configured folders.',
  lmstudio: 'No server models detected. Probe an active local model server above.',
};

export const LocalModelsListSection: React.FC<LocalModelsListSectionProps> = ({
  filterTab,
  ggufModels,
  lmsModels,
  instances,
  hardware,
  operatingModelPath,
  activeConfigPath,
  modelLoadErrors,
  verifyingPath,
  isModelActive,
  onSetActive,
  onToggleConfig,
  onDirectLoad,
  onUnload,
  onVerify,
  editingProfile,
  setEditingProfile,
  profileEstimate,
  estimatingProfile,
  onEstimateProfile,
  onSaveProfileOnly,
  onSaveAndLoadProfile,
  savingProfile,
}) => {
  const visibleGguf = ggufModels.filter((m) => {
    if (filterTab === 'loaded') {
      return instances.some((inst) => inst.model_path === m.file_path);
    }
    return filterTab !== 'lmstudio';
  });
  const visibleLms = filterTab === 'all' || filterTab === 'lmstudio' ? lmsModels : [];

  return (
    <div className="space-y-2.5">
      {visibleGguf.map((m) => {
        const instance = instances.find((inst) => inst.model_path === m.file_path);
        return (
          <GgufModelCard
            key={`gguf-card-${m.file_path}`}
            model={m}
            instance={instance}
            isAppleSilicon={Boolean(hardware?.is_apple_silicon)}
            isOperating={operatingModelPath === m.file_path}
            isConfigOpen={activeConfigPath === m.file_path}
            loadError={modelLoadErrors[m.file_path]}
            isCurrentActive={isModelActive(m.file_path)}
            verifyingPath={verifyingPath}
            onSetActive={onSetActive}
            onToggleConfig={onToggleConfig}
            onDirectLoad={onDirectLoad}
            onUnload={onUnload}
            onVerify={onVerify}
            editingProfile={editingProfile}
            setEditingProfile={setEditingProfile}
            profileEstimate={profileEstimate}
            estimatingProfile={estimatingProfile}
            onEstimateProfile={onEstimateProfile}
            onSaveProfileOnly={onSaveProfileOnly}
            onSaveAndLoadProfile={onSaveAndLoadProfile}
            savingProfile={savingProfile}
          />
        );
      })}

      {visibleLms.map((m) => (
        <LMStudioModelCard
          key={`lms-row-${m.id}`}
          model={m}
          isCurrentActive={isModelActive(m.id)}
          onSetActive={onSetActive}
        />
      ))}

      {visibleGguf.length === 0 && visibleLms.length === 0 && (
        <div className="rounded-xl border border-dashed border-border-muted bg-canvas/50 p-6 text-center text-xs text-fg-muted">
          {EMPTY_BY_FILTER[filterTab]}
        </div>
      )}
    </div>
  );
};

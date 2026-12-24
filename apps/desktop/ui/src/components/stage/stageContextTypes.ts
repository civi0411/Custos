import type { ArtifactRecord } from '@/components/chat/artifacts/artifactTypes';
import type {
  ArtifactRef,
  StageArtifact,
  StageConfirmRequest,
  StageHost,
} from '@/types/stage';
import type { StagePlacement } from './placement';

export interface StageScopeBridge {
  workbenchId?: string;
  workspaceId?: string;
  taskId?: string;
  roomId?: string;
  sessionId?: string;
  canvasGroupCount?: number;
  activeGroupId?: string;
  splitOpen?: boolean;
  activeStageTabInCanvas?: boolean;
  isDockStageActive?: boolean;
  openStageCanvasTab?: (artifact: StageArtifact, targetGroupId?: string) => void;
  openWorkbenchTab?: StageHost['openTab'];
  onHandoffToBoss?: (artifact: StageArtifact, prompt?: string) => void;
  onActivateBotsStage?: () => void;
  canApproveDeliverable?: (artifact: StageArtifact) => boolean;
  onApproveDeliverable?: (artifact: StageArtifact) => Promise<void>;
}

export interface StageContextValue {
  activeRef: ArtifactRef | null;
  artifact: StageArtifact | null;
  versions: StageArtifact[];
  loading: boolean;
  error: string | null;
  shelf: StageArtifact[];
  shelfLoading: boolean;
  shelfError: string | null;
  unreadUpdate: boolean;
  zenOpen: boolean;
  setZenOpen: (open: boolean) => void;
  toggleZen: () => void;
  confirmRequest: (StageConfirmRequest & { resolve: (ok: boolean) => void }) | null;
  resolveConfirm: (ok: boolean) => void;
  host: StageHost;
  registerScopeBridge: (bridge: StageScopeBridge) => () => void;
  open: (target: ArtifactRef | StageArtifact, opts?: { forcePlacement?: StagePlacement }) => Promise<void>;
  openFromTurn: (rec: ArtifactRecord, allVersions?: ArtifactRecord[]) => void;
  announceLiveArtifact: (rec: ArtifactRecord, allVersions?: ArtifactRecord[]) => void;
  selectVersion: (version: number) => Promise<void>;
  saveHumanEdit: (content: string) => Promise<StageArtifact | null>;
  refreshShelf: () => Promise<void>;
  markStageViewed: () => void;
  closeStage: () => void;
  notifyCanvasClosed: () => void;
  openStageShelf: () => void;
  canApproveCurrentDeliverable: boolean;
  approveCurrentDeliverable: () => Promise<void>;
  compareRef: ArtifactRef | null;
  compareArtifact: StageArtifact | null;
  compareLoading: boolean;
  compareError: string | null;
  openCompare: (target: ArtifactRef | StageArtifact) => Promise<void>;
  closeCompare: () => void;
}

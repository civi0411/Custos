export interface EvidenceWorkbenchPaneProps {
  initialRunId?: string;
  selectedRunId?: string;
  onShowToast?: (msg: string) => void;
  onAskAgent?: (draft: string) => void;
}

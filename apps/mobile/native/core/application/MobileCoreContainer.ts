import { DurableDraftStore } from '../domain/DurableDraftStore';
import type { HostVaultPort } from '../domain/MobileModels';
import type { DaemonTransportPort } from '../domain/TransportPorts';
import { PairingService } from './PairingService';
import { SessionService } from './SessionService';
import { SetupAndSettingsService } from './SetupAndSettingsService';
import { SourceControlService } from './SourceControlService';
import { TeamService } from './TeamService';
import { TerminalAndOpsService } from './TerminalAndOpsService';
import { TriageService } from './TriageService';
import { WorkPulseService } from './WorkPulseService';

/** Single OOP Composition Root for Custos Mobile 2.0 (Zero React, Zero Expo). */
export class MobileCoreContainer {
  public readonly drafts: DurableDraftStore;
  public readonly pairing: PairingService;
  public readonly triage: TriageService;
  public readonly team: TeamService;
  public readonly sessions: SessionService;
  public readonly sourceControl: SourceControlService;
  public readonly ops: TerminalAndOpsService;
  public readonly work: WorkPulseService;
  public readonly setupSettings: SetupAndSettingsService;

  constructor(
    public readonly vault: HostVaultPort,
    public readonly transport: DaemonTransportPort,
  ) {
    this.drafts = new DurableDraftStore();
    this.pairing = new PairingService(vault, transport);
    this.triage = new TriageService(transport);
    this.team = new TeamService(transport);
    this.sessions = new SessionService(transport);
    this.sourceControl = new SourceControlService(transport);
    this.ops = new TerminalAndOpsService(transport);
    this.work = new WorkPulseService(transport);
    this.setupSettings = new SetupAndSettingsService(transport);
  }
}

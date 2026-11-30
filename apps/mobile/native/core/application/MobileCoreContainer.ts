import type { HostVaultPort } from '../domain/pairing/PairingModels';
import type { DaemonTransportPort } from '../domain/transport/TransportPorts';
import { GuardService } from './GuardService';
import { PairingService } from './PairingService';
import { PersonaService } from './PersonaService';
import { AutomationService, TelemetryService, WorkspaceService } from './WorkspaceService';

export class MobileCoreContainer {
  public readonly pairing: PairingService;
  public readonly guard: GuardService;
  public readonly personas: PersonaService;
  public readonly workspaces: WorkspaceService;
  public readonly automations: AutomationService;
  public readonly telemetry: TelemetryService;

  constructor(
    public readonly vault: HostVaultPort,
    public readonly transport: DaemonTransportPort
  ) {
    this.pairing = new PairingService(vault, transport);
    this.guard = new GuardService(transport);
    this.personas = new PersonaService(transport);
    this.workspaces = new WorkspaceService(transport);
    this.automations = new AutomationService(transport);
    this.telemetry = new TelemetryService(transport);
  }
}


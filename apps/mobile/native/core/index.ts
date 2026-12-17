export * from './domain/CustosThemeTokens';
export * from './domain/CustosMascotCatalog';
export * from './domain/MobileModels';
export * from './domain/TransportPorts';
export * from './domain/DurableDraftStore';
export * from './application/MobileCoreContainer';
export * from './application/PairingService';
export * from './application/TriageService';
export * from './application/TeamService';
export * from './application/SessionService';
export * from './application/SetupAndSettingsService';
export * from './application/SourceControlService';
export * from './application/TerminalAndOpsService';
export * from './application/WorkPulseService';
export * from './infrastructure/CustosDirectRpcTransport';
export * from './infrastructure/UniversalVaultAdapter';
export * from './continuity';

import { MobileCoreContainer } from './application/MobileCoreContainer';
import { CustosDirectRpcTransport } from './infrastructure/CustosDirectRpcTransport';
import { UniversalVaultAdapter } from './infrastructure/UniversalVaultAdapter';

let singleton: MobileCoreContainer | null = null;

export function getMobileCore(): MobileCoreContainer {
  if (!singleton) {
    singleton = new MobileCoreContainer(
      new UniversalVaultAdapter(),
      new CustosDirectRpcTransport(),
    );
  }
  return singleton;
}

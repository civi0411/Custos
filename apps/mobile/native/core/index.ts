export * from './domain/pairing/PairingModels';
export * from './domain/workbenches/WorkbenchModels';
export * from './domain/personas/PersonaModels';
export * from './domain/workspace/WorkspaceModels';
export * from './domain/transport/TransportPorts';
export * from './application/MobileCoreContainer';
export * from './application/PairingService';
export * from './application/GuardService';
export * from './application/PersonaService';
export * from './application/WorkspaceService';

import { MobileCoreContainer } from './application/MobileCoreContainer';
import { CustosDirectRpcTransport } from './infrastructure/rpc/CustosDirectRpcTransport';
import { WebVaultAdapter } from './infrastructure/storage/WebVaultAndKvAdapters';

let singleton: MobileCoreContainer | null = null;

export function getMobileCore(): MobileCoreContainer {
  if (!singleton) {
    singleton = new MobileCoreContainer(new WebVaultAdapter(), new CustosDirectRpcTransport());
  }
  return singleton;
}


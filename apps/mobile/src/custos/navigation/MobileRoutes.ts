/**
 * Canonical Mobile Navigation Routes (ported from Orca Mobile Expo Router sitemap, rebranded to Custos).
 */

export type CustosMobileRoute =
  | { name: 'home'; path: '/' }
  | { name: 'pair'; path: '/pair' }
  | { name: 'pair_scan'; path: '/pair-scan' }
  | { name: 'pair_confirm'; path: '/pair-confirm'; hostId: string; epoch: number }
  | { name: 'host_home'; path: `/h/${string}`; hostId: string }
  | { name: 'persona_panel'; path: `/h/${string}/personas/${string}`; hostId: string; personaId: string }
  | { name: 'group_room'; path: `/h/${string}/rooms/${string}`; hostId: string; roomId: string }
  | { name: 'web_shell'; path: `/h/${string}/web-shell`; hostId: string }
  | { name: 'notifications'; path: '/notifications' }
  | { name: 'settings'; path: '/settings' }
  | { name: 'voice_settings'; path: '/voice-settings' }
  | { name: 'connection_log'; path: '/connection-log' };

export function buildPersonaRoute(hostId: string, personaId: string): CustosMobileRoute {
  return {
    name: 'persona_panel',
    path: `/h/${hostId}/personas/${personaId}`,
    hostId,
    personaId,
  };
}

export function buildRoomRoute(hostId: string, roomId: string): CustosMobileRoute {
  return {
    name: 'group_room',
    path: `/h/${hostId}/rooms/${roomId}`,
    hostId,
    roomId,
  };
}


/**
 * Typed navigation & handoff contract for the dedicated Boss & Bots Room (`/bots`).
 * Single source of truth replacing ad-hoc CustomEvent routing across shell chrome and explorers.
 */

export interface BossRoomTarget {
  personaId?: string;
  threadId?: string;
  roomId?: string;
  workspaceId?: string;
  assignModel?: string;
  prompt?: string;
  createNew?: boolean;
  edit?: boolean;
}

export function buildBossRoomRoute(target: BossRoomTarget = {}): string {
  const params = new URLSearchParams();
  if (target.createNew) {
    params.set('new', '1');
  } else if (target.assignModel) {
    params.set('assignModel', target.assignModel);
  } else if (target.roomId) {
    params.set('room', target.roomId);
  } else if (target.personaId) {
    params.set('persona', target.personaId);
    if (target.threadId) {
      params.set('thread', target.threadId);
    }
    if (target.edit) {
      params.set('edit', '1');
    }
  }
  if (target.workspaceId) {
    params.set('workspace', target.workspaceId);
  }
  if (target.prompt && target.prompt.trim()) {
    // shortcut: URL query cap 4000 UTF-16 chars; pass artifact/run IDs for full payloads.
    params.set('prompt', target.prompt.trim().slice(0, 4000));
  }
  const qs = params.toString();
  return qs ? `/bots?${qs}` : '/bots';
}

export function parseBossRoomSearch(search: string): BossRoomTarget {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return {
    personaId: params.get('persona') || undefined,
    threadId: params.get('thread') || undefined,
    roomId: params.get('room') || undefined,
    workspaceId: params.get('workspace') || undefined,
    assignModel: params.get('assignModel') || undefined,
    prompt: params.get('prompt') || undefined,
    createNew: params.get('new') === '1',
    edit: params.get('edit') === '1',
  };
}

/** Converts a BossRoomTarget into the canonical `custos://bots?...` URI consumed by BotsWorkbenchPane and companion panels. */
export function toBotsPaneUrl(target: BossRoomTarget): string {
  const route = buildBossRoomRoute(target);
  const queryIdx = route.indexOf('?');
  return queryIdx >= 0 ? `custos://bots${route.slice(queryIdx)}` : 'custos://bots';
}

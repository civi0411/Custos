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
  handoffId?: string;
  createNew?: boolean;
  edit?: boolean;
}

const MAX_BOSS_HANDOFFS = 32;
const URL_PROMPT_INLINE_LIMIT = 512;
const bossHandoffs = new Map<string, string>();
let handoffSeq = 0;

export function stashBossHandoff(prompt: string): string {
  const id = `bh_${Date.now().toString(36)}_${++handoffSeq}`;
  bossHandoffs.set(id, prompt);
  while (bossHandoffs.size > MAX_BOSS_HANDOFFS) {
    const oldest = bossHandoffs.keys().next().value;
    if (oldest) bossHandoffs.delete(oldest);
    else break;
  }
  return id;
}

export function peekBossHandoff(id?: string | null): string | undefined {
  return id ? bossHandoffs.get(id) : undefined;
}

export function consumeBossHandoff(id?: string | null): string | undefined {
  if (!id) return undefined;
  const value = bossHandoffs.get(id);
  bossHandoffs.delete(id);
  return value;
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
  const trimmedPrompt = target.prompt?.trim();
  if (target.handoffId) {
    params.set('handoff', target.handoffId);
  } else if (trimmedPrompt) {
    if (trimmedPrompt.length > URL_PROMPT_INLINE_LIMIT) {
      params.set('handoff', stashBossHandoff(trimmedPrompt));
    } else {
      params.set('prompt', trimmedPrompt);
    }
  }
  const qs = params.toString();
  return qs ? `/bots?${qs}` : '/bots';
}

export function parseBossRoomSearch(search: string): BossRoomTarget {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const handoffId = params.get('handoff') || undefined;
  return {
    personaId: params.get('persona') || undefined,
    threadId: params.get('thread') || undefined,
    roomId: params.get('room') || undefined,
    workspaceId: params.get('workspace') || undefined,
    assignModel: params.get('assignModel') || undefined,
    handoffId,
    prompt: (handoffId ? peekBossHandoff(handoffId) : undefined) || params.get('prompt') || undefined,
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

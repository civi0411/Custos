import React from 'react';

export const BOT_MASCOT_IDS = [
  'A1', 'B1', 'D1', 'E1', 'F1', 'G1', 'H1', 'H2', 'I1', 'J1',
  'K2', 'L2', 'M1', 'N1', 'O1', 'P3', 'Q1', 'R3', 'S2', 'T1',
] as const;

export const BOT_AVATAR_COLORS = [
  '#b3dbf4', '#c9b8e8', '#f4c4cf', '#f8cfa8', '#f6e3a1',
  '#c5dfb5', '#b5e3d8', '#8fa3b8', '#ffffff', '#3a3f4b', '#1f2126',
] as const;

export const BOT_OUTFITS = [
  'tie', 'detective', 'hard-hat', 'reviewer', 'night-shift',
  'artist', 'scientist', 'party', 'security',
] as const;

export type BotOutfitId = (typeof BOT_OUTFITS)[number];

export interface BotAvatarConfig {
  mascot: string;
  color: string;
  outfit?: string | null;
}

const AVATAR_STORAGE_KEY = 'custos.bots.avatars.v1';

const DEFAULT_TEMPLATE_OUTFITS: Record<string, BotOutfitId> = {
  boss: 'tie',
  'pr-guardian': 'reviewer',
  'bug-hunter': 'detective',
  'ci-watch': 'hard-hat',
  'repo-scout': 'security',
  'paper-analyst': 'scientist',
  'docs-drift': 'reviewer',
  'daily-brief': 'party',
  'inbox-drafter': 'night-shift',
  'alpha-scout': 'tie',
  'incident-commander': 'security',
};

function hashId(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.24;
}

function readStoredMap(): Record<string, BotAvatarConfig> {
  try {
    const raw = localStorage.getItem(AVATAR_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function getBotAvatarConfig(botId: string, remoteAvatar?: BotAvatarConfig | null): BotAvatarConfig {
  if (remoteAvatar?.mascot && remoteAvatar?.color) {
    return {
      mascot: remoteAvatar.mascot,
      color: remoteAvatar.color,
      outfit: remoteAvatar.outfit ?? null,
    };
  }
  const stored = typeof window !== 'undefined' ? readStoredMap()[botId] : undefined;
  if (stored?.mascot && stored?.color) return stored;
  if (botId === 'boss') {
    return { mascot: 'A1', color: '#1f2126', outfit: 'tie' };
  }
  const h = hashId(botId || 'bot');
  return {
    mascot: BOT_MASCOT_IDS[h % BOT_MASCOT_IDS.length],
    color: BOT_AVATAR_COLORS[h % (BOT_AVATAR_COLORS.length - 3)],
    outfit: DEFAULT_TEMPLATE_OUTFITS[botId] ?? null,
  };
}

export function saveBotAvatarConfig(botId: string, config: BotAvatarConfig): void {
  try {
    const map = readStoredMap();
    map[botId] = config;
    localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify(map));
    window.dispatchEvent(new CustomEvent('custos:bot-avatar-updated', { detail: { botId } }));
  } catch { /* ignore quota */ }
}

/** Exact 5x4 Orca outfit sprite coordinates (1320x1056 sheet, 264x264 cell). */
export function getOutfitSpriteStyle(mascot: string, outfit: string): React.CSSProperties {
  const idx = Math.max(0, BOT_MASCOT_IDS.indexOf(mascot as (typeof BOT_MASCOT_IDS)[number]));
  const col = idx % 5;
  const row = Math.floor(idx / 5);
  const xOffset = mascot === 'G1' && outfit === 'hard-hat' ? 0.125 : 0;
  return {
    position: 'absolute',
    maxWidth: 'none',
    width: '500%',
    height: '400%',
    left: `calc((${xOffset} - ${col}) * 100%)`,
    top: `calc(${-row} * 100%)`,
  };
}

export const BotAvatar: React.FC<{
  botId: string;
  size?: number;
  rounded?: 'md' | 'full';
  config?: BotAvatarConfig | null;
  isBoss?: boolean;
  badge?: 'attention' | 'working' | 'paused' | null;
  className?: string;
}> = ({ botId, size = 24, rounded = 'md', config, isBoss = false, badge = null, className = '' }) => {
  const [, setTick] = React.useState(0);
  React.useEffect(() => {
    const onUpdate = (e: Event) => {
      if ((e as CustomEvent)?.detail?.botId === botId) setTick((t) => t + 1);
    };
    window.addEventListener('custos:bot-avatar-updated', onUpdate);
    return () => window.removeEventListener('custos:bot-avatar-updated', onUpdate);
  }, [botId]);

  const resolved = getBotAvatarConfig(botId, config);
  const darkTile = isDarkHex(resolved.color);
  const radiusClass = rounded === 'full' ? 'rounded-full' : 'rounded-md';
  const outfit = resolved.outfit && BOT_OUTFITS.includes(resolved.outfit as BotOutfitId)
    ? resolved.outfit
    : null;
  // Orca 'reviewer' outfit redraws the full mascot reading a page, replacing the base sprite.
  const hideBaseMascot = outfit === 'reviewer';
  const bossRingClass = isBoss
    ? 'ring-[1.5px] ring-emerald-500/65 dark:ring-amber-400/55 shadow-[0_0_0_1px_rgba(16,185,129,0.12)]'
    : '';

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center select-none transition-transform duration-150 ${className}`}
      style={{ width: size, height: size }}
    >
      <span
        className={`relative block h-full w-full overflow-hidden ${radiusClass} ${bossRingClass} ${badge === 'paused' ? 'opacity-45' : ''}`}
        style={{ backgroundColor: resolved.color }}
      >
        {!hideBaseMascot && (
          <>
            <img
              src={`/bot-mascots/${resolved.mascot}.webp`}
              alt=""
              draggable={false}
              className="h-full w-full object-contain p-[8%]"
            />
            {darkTile && (
              <img
                src={`/bot-mascots/${resolved.mascot}-rim.webp`}
                alt=""
                draggable={false}
                className="pointer-events-none absolute inset-0 h-full w-full object-contain p-[8%]"
              />
            )}
          </>
        )}
        {outfit && (
          <span className="pointer-events-none absolute inset-[8%] overflow-hidden">
            <img
              src={`/bot-mascots/outfits/${outfit}.webp`}
              alt=""
              draggable={false}
              style={getOutfitSpriteStyle(resolved.mascot, outfit)}
            />
          </span>
        )}
      </span>
      {badge === 'attention' && (
        <span className="pointer-events-none absolute -right-0.5 -bottom-0.5 size-2 rounded-full bg-task-blocked ring-2 ring-surface-1" />
      )}
      {badge === 'working' && (
        <span className="pointer-events-none absolute -right-0.5 -bottom-0.5 size-2 rounded-full bg-task-active animate-pulse ring-2 ring-surface-1" />
      )}
    </span>
  );
};

export const BotGroupFaces: React.FC<{ memberIds: string[]; size?: number }> = ({ memberIds, size = 20 }) => {
  const visible = memberIds.slice(0, 3);
  const extra = Math.max(0, memberIds.length - 3);
  return (
    <span className="inline-flex items-center -space-x-1.5 shrink-0">
      {visible.map((id) => (
        <BotAvatar key={id} botId={id} size={size} rounded="full" className="ring-1 ring-surface-1" />
      ))}
      {extra > 0 && (
        <span
          className="inline-flex items-center justify-center rounded-full bg-surface-3 text-[9px] font-mono text-fg-muted ring-1 ring-surface-1"
          style={{ width: size, height: size }}
        >
          +{extra}
        </span>
      )}
    </span>
  );
};

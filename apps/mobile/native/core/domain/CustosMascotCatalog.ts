/**
 * Shared 16 original Custos Nocturnal Owl & Woodland Guardian mascots
 * + 9 role outfits with seamless legacy alias migration. Zero third-party sprites.
 */

export const CUSTOS_MASCOT_IDS = [
  'snowy-owl',
  'barn-owl',
  'horned-owl',
  'sage-owl',
  'amethyst-owl',
  'amber-owl',
  'slate-owl',
  'blossom-owl',
  'red-fox',
  'arctic-fox',
  'red-panda',
  'moon-cat',
  'cloud-bunny',
  'pine-bear',
  'star-shiba',
  'velvet-raven',
] as const;

export type CustosMascotId = (typeof CUSTOS_MASCOT_IDS)[number];

export const CUSTOS_OUTFIT_IDS = [
  'tie',
  'detective',
  'hard-hat',
  'reviewer',
  'night-shift',
  'artist',
  'scientist',
  'party',
  'security',
] as const;

export type CustosOutfitId = (typeof CUSTOS_OUTFIT_IDS)[number];

export const CUSTOS_AVATAR_COLORS = [
  '#b3dbf4', '#c9b8e8', '#f4c4cf', '#f8cfa8', '#f6e3a1',
  '#c5dfb5', '#b5e3d8', '#8fa3b8', '#ffffff', '#3a3f4b', '#1f2126',
] as const;

export interface MobileBotAvatarSpec {
  mascot: CustosMascotId;
  color: string;
  outfit: CustosOutfitId | null;
}

const LEGACY_MASCOT_ALIASES: Record<string, CustosMascotId> = {
  A1: 'snowy-owl',
  B1: 'sage-owl',
  D1: 'cloud-bunny',
  E1: 'barn-owl',
  F1: 'slate-owl',
  G1: 'blossom-owl',
  H1: 'horned-owl',
  H2: 'arctic-fox',
  I1: 'pine-bear',
  J1: 'red-fox',
  K2: 'amber-owl',
  L2: 'star-shiba',
  M1: 'amethyst-owl',
  N1: 'velvet-raven',
  O1: 'red-panda',
  P3: 'moon-cat',
  Q1: 'barn-owl',
  R3: 'sage-owl',
  S2: 'slate-owl',
  T1: 'snowy-owl',
};

const DEFAULT_TEMPLATE_MASCOTS: Record<string, CustosMascotId> = {
  boss: 'snowy-owl',
  'pr-guardian': 'sage-owl',
  'bug-hunter': 'red-fox',
  'ci-watch': 'pine-bear',
  'repo-scout': 'velvet-raven',
  'paper-analyst': 'amethyst-owl',
  'docs-drift': 'barn-owl',
  'daily-brief': 'blossom-owl',
  'inbox-drafter': 'moon-cat',
  'alpha-scout': 'amber-owl',
  'incident-commander': 'horned-owl',
};

const DEFAULT_TEMPLATE_OUTFITS: Record<string, CustosOutfitId> = {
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

export function resolveCustosMascotId(raw?: string | null): CustosMascotId {
  if (!raw) return 'snowy-owl';
  if ((CUSTOS_MASCOT_IDS as readonly string[]).includes(raw)) return raw as CustosMascotId;
  return LEGACY_MASCOT_ALIASES[raw] ?? 'snowy-owl';
}

export function resolveCustosOutfitId(raw?: string | null): CustosOutfitId | null {
  if (!raw) return null;
  return (CUSTOS_OUTFIT_IDS as readonly string[]).includes(raw) ? (raw as CustosOutfitId) : null;
}

export function isDarkTileHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.24;
}

export function resolveMobileBotAvatar(
  botId: string,
  remote?: { mascot?: string | null; color?: string | null; outfit?: string | null } | null,
): MobileBotAvatarSpec {
  if (remote?.mascot && remote?.color) {
    return {
      mascot: resolveCustosMascotId(remote.mascot),
      color: remote.color,
      outfit: resolveCustosOutfitId(remote.outfit),
    };
  }
  if (botId === 'boss') {
    return { mascot: 'snowy-owl', color: '#1f2126', outfit: 'tie' };
  }
  const h = hashId(botId || 'bot');
  return {
    mascot: DEFAULT_TEMPLATE_MASCOTS[botId] ?? CUSTOS_MASCOT_IDS[h % CUSTOS_MASCOT_IDS.length],
    color: CUSTOS_AVATAR_COLORS[h % (CUSTOS_AVATAR_COLORS.length - 3)],
    outfit: DEFAULT_TEMPLATE_OUTFITS[botId] ?? null,
  };
}

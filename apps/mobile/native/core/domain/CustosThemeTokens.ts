/**
 * Exact 1:1 visual token parity with Custos Desktop (`apps/desktop/ui/src/styles/theme.css`).
 * Dark = Warm Obsidian (#171716), Light = Warm Paper (#faf9f6).
 */

export type ThemeMode = 'dark' | 'light';

export type MobileWorkbenchId = 'copilot' | 'coding' | 'research' | 'quant';

export interface CustosPalette {
  mode: ThemeMode;
  bgCanvas: string;
  bgCanvasInset: string;
  surface0: string;
  surface1: string;
  surface2: string;
  surface3: string;
  borderSubtle: string;
  borderDefault: string;
  borderStrong: string;
  fgEditor: string;
  fgSubtle: string;
  fgMuted: string;
  accent: string;
  accentSoft: string;
  taskActive: string;
  taskBlocked: string;
  taskFailed: string;
  taskDone: string;
  overlayBackdrop: string;
  workbenches: Record<
    MobileWorkbenchId,
    { label: string; accent: string; softBg: string; owlAsset: string }
  >;
}

export const CUSTOS_DARK_PALETTE: CustosPalette = {
  mode: 'dark',
  bgCanvas: '#171716',
  bgCanvasInset: '#121211',
  surface0: '#121211',
  surface1: '#1d1c1b',
  surface2: '#252422',
  surface3: '#2f2d2b',
  borderSubtle: '#2a2927',
  borderDefault: '#353330',
  borderStrong: '#474440',
  fgEditor: '#f2f0ec',
  fgSubtle: '#adaaa3',
  fgMuted: '#8c8880',
  accent: '#47d7a8',
  accentSoft: 'rgba(71, 215, 168, 0.14)',
  taskActive: '#47d7a8',
  taskBlocked: '#f5b84c',
  taskFailed: '#f27878',
  taskDone: '#3ec796',
  overlayBackdrop: 'rgba(0, 0, 0, 0.72)',
  workbenches: {
    copilot: {
      label: 'Copilot',
      accent: '#7dd3fc',
      softBg: 'rgba(125, 211, 252, 0.14)',
      owlAsset: '/assets/owl-copilot.png',
    },
    coding: {
      label: 'Coding',
      accent: '#47d7a8',
      softBg: 'rgba(71, 215, 168, 0.14)',
      owlAsset: '/assets/owl-coding.png',
    },
    research: {
      label: 'Research',
      accent: '#c4b5fd',
      softBg: 'rgba(196, 181, 253, 0.14)',
      owlAsset: '/assets/owl-research.png',
    },
    quant: {
      label: 'Quant',
      accent: '#f5c156',
      softBg: 'rgba(245, 193, 86, 0.14)',
      owlAsset: '/assets/owl-quant.png',
    },
  },
};

export const CUSTOS_LIGHT_PALETTE: CustosPalette = {
  mode: 'light',
  bgCanvas: '#faf9f6',
  bgCanvasInset: '#f3f1ec',
  surface0: '#f3f1ec',
  surface1: '#ffffff',
  surface2: '#ebe8e1',
  surface3: '#e1ddd4',
  borderSubtle: '#e8e4dc',
  borderDefault: '#dcd7ce',
  borderStrong: '#c9c3b8',
  fgEditor: '#141413',
  fgSubtle: '#5f5e59',
  fgMuted: '#6f6d66',
  accent: '#0f766e',
  accentSoft: 'rgba(15, 118, 110, 0.10)',
  taskActive: '#0f766e',
  taskBlocked: '#b45309',
  taskFailed: '#dc2626',
  taskDone: '#15803d',
  overlayBackdrop: 'rgba(20, 20, 19, 0.42)',
  workbenches: {
    copilot: {
      label: 'Copilot',
      accent: '#2563eb',
      softBg: 'rgba(37, 99, 235, 0.10)',
      owlAsset: '/assets/owl-copilot.png',
    },
    coding: {
      label: 'Coding',
      accent: '#0f766e',
      softBg: 'rgba(15, 118, 110, 0.10)',
      owlAsset: '/assets/owl-coding.png',
    },
    research: {
      label: 'Research',
      accent: '#6d4aff',
      softBg: 'rgba(109, 74, 255, 0.10)',
      owlAsset: '/assets/owl-research.png',
    },
    quant: {
      label: 'Quant',
      accent: '#b45309',
      softBg: 'rgba(180, 83, 9, 0.10)',
      owlAsset: '/assets/owl-quant.png',
    },
  },
};

export function getCustosPalette(mode: ThemeMode): CustosPalette {
  return mode === 'light' ? CUSTOS_LIGHT_PALETTE : CUSTOS_DARK_PALETTE;
}

export function normalizeWorkbenchId(raw?: string | null): MobileWorkbenchId {
  const clean = (raw || '').trim().toLowerCase();
  if (clean === 'coding' || clean === 'engineering' || clean === 'code') return 'coding';
  if (clean === 'research' || clean === 'science') return 'research';
  if (clean === 'quant' || clean === 'trading') return 'quant';
  return 'copilot';
}

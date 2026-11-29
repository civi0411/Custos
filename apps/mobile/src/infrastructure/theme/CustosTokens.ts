import type { WorkbenchId } from '../../domain/models/CustosModels'

/**
 * Unified Custos Mobile Design Tokens aligned with
 * `desktop_ui_architecture_standards.md` (JetBlack Luxury) & `apps/desktop/ui/src/styles/theme.css`.
 */
export const CUSTOS_PALETTES = {
  dark: {
    bgCanvas: '#0D0E11',
    bgSurface: '#141518',
    bgElevated: '#18181B',
    bgTranslucent: 'rgba(255, 255, 255, 0.04)',
    borderSubtle: 'rgba(255, 255, 255, 0.06)',
    borderNormal: 'rgba(255, 255, 255, 0.10)',
    borderActive: 'rgba(255, 255, 255, 0.20)',
    textPrimary: '#FFFFFF',
    textSecondary: 'rgba(255, 255, 255, 0.60)',
    textMuted: 'rgba(255, 255, 255, 0.40)',
    accent: '#10A37F',
    statusGreen: '#34D399',
    statusAmber: '#FBBF24',
    statusBlue: '#38BDF8',
    statusRose: '#F43F5E',
  },
  light: {
    bgCanvas: '#F8FAFC',
    bgSurface: '#FFFFFF',
    bgElevated: '#F1F5F9',
    bgTranslucent: 'rgba(15, 23, 42, 0.04)',
    borderSubtle: 'rgba(15, 23, 42, 0.08)',
    borderNormal: 'rgba(15, 23, 42, 0.14)',
    borderActive: 'rgba(15, 23, 42, 0.28)',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    textMuted: '#94A3B8',
    accent: '#059669',
    statusGreen: '#059669',
    statusAmber: '#D97706',
    statusBlue: '#0284C7',
    statusRose: '#E11D48',
  },
} as const

export const WORKBENCH_ACCENTS: Record<WorkbenchId, string> = {
  assistant: '#60A5FA',
  coding: '#34D399',
  research: '#A78BFA',
  quant: '#FBBF24',
}

export const CUSTOS_TYPOGRAPHY = {
  sans: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
  mono: 'JetBrains Mono, SF Mono, Menlo, monospace',
} as const


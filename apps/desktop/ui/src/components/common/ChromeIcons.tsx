import React from 'react';

/**
 * Orca-inspired filled-slab panel toggle icon (Left / Bottom / Right).
 * When `filled` is true (panel open), the active slab is solid `currentColor`;
 * when false (panel closed), a crisp hairline divider is drawn instead.
 */
export const PanelSlabIcon: React.FC<{
  side: 'left' | 'bottom' | 'right';
  filled?: boolean;
  size?: number;
  className?: string;
}> = ({ side, filled = false, size = 15, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <rect
      x="1.5"
      y="2.75"
      width="13"
      height="10.5"
      rx="2.2"
      stroke="currentColor"
      strokeWidth="1.35"
    />
    {side === 'left' &&
      (filled ? (
        <path
          d="M3.7 2.75H6.1V13.25H3.7A2.2 2.2 0 0 1 1.5 11.05V4.95A2.2 2.2 0 0 1 3.7 2.75Z"
          fill="currentColor"
        />
      ) : (
        <line x1="5.8" y1="3.1" x2="5.8" y2="12.9" stroke="currentColor" strokeWidth="1.25" />
      ))}
    {side === 'right' &&
      (filled ? (
        <path
          d="M12.3 2.75H9.9V13.25H12.3A2.2 2.2 0 0 1 14.5 11.05V4.95A2.2 2.2 0 0 0 12.3 2.75Z"
          fill="currentColor"
        />
      ) : (
        <line x1="10.2" y1="3.1" x2="10.2" y2="12.9" stroke="currentColor" strokeWidth="1.25" />
      ))}
    {side === 'bottom' &&
      (filled ? (
        <path
          d="M1.5 9.4H14.5V11.05A2.2 2.2 0 0 1 12.3 13.25H3.7A2.2 2.2 0 0 1 1.5 11.05V9.4Z"
          fill="currentColor"
        />
      ) : (
        <line x1="1.85" y1="9.6" x2="14.15" y2="9.6" stroke="currentColor" strokeWidth="1.25" />
      ))}
  </svg>
);

export const PanelLeftOpenIcon: React.FC<{ className?: string }> = ({ className }) => (
  <PanelSlabIcon side="left" filled className={className} />
);
export const PanelLeftClosedIcon: React.FC<{ className?: string }> = ({ className }) => (
  <PanelSlabIcon side="left" filled={false} className={className} />
);
export const PanelBottomOpenIcon: React.FC<{ className?: string }> = ({ className }) => (
  <PanelSlabIcon side="bottom" filled className={className} />
);
export const PanelBottomClosedIcon: React.FC<{ className?: string }> = ({ className }) => (
  <PanelSlabIcon side="bottom" filled={false} className={className} />
);
export const PanelRightOpenIcon: React.FC<{ className?: string }> = ({ className }) => (
  <PanelSlabIcon side="right" filled className={className} />
);
export const PanelRightClosedIcon: React.FC<{ className?: string }> = ({ className }) => (
  <PanelSlabIcon side="right" filled={false} className={className} />
);
export const PanelBottomSlabIcon: React.FC<{ className?: string; active?: boolean }> = ({
  className,
  active = false,
}) => <PanelSlabIcon side="bottom" filled={active} className={className} />;
export const PanelRightSlabIcon: React.FC<{ className?: string; active?: boolean }> = ({
  className,
  active = false,
}) => <PanelSlabIcon side="right" filled={active} className={className} />;

/** Gauge with needle pinned past max (quota window exhausted / >= 99.5% used). */
export const GaugeMaxIcon: React.FC<{ className?: string; strokeWidth?: number }> = ({
  className = '',
  strokeWidth = 2,
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <path d="M3.34 19a10 10 0 1 1 17.32 0" />
    <path d="m12 14 5-5" />
    <path d="M19 6l1.5-1.5" />
  </svg>
);

/** Monochrome `currentColor` GitHub Octocat mark on 16x16 grid. */
export const GitHubMarkIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" {...props}>
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
  </svg>
);

/** Overlapping circular icon stack (`-space-x-1`) for multi-provider / multi-agent chips. */
export const IconStack: React.FC<{ items: React.ReactNode[]; max?: number; className?: string }> = ({
  items,
  max = 3,
  className = '',
}) => {
  const shown = items.slice(0, max);
  const extra = items.length - shown.length;
  return (
    <span className={`inline-flex items-center -space-x-1 ${className}`}>
      {shown.map((icon, index) => (
        <span
          key={index}
          className="inline-flex size-4 items-center justify-center rounded-full border border-border-subtle bg-surface-1 p-0.5 shadow-2xs"
        >
          {icon}
        </span>
      ))}
      {extra > 0 && (
        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full border border-border-subtle bg-surface-2 px-1 text-[9px] font-mono text-fg-muted">
          +{extra}
        </span>
      )}
    </span>
  );
};

/**
 * Calm horizontal usage meter:
 * - `tone="plain"` (StatusBar): neutral fill (`bg-fg-muted/55`) so the bottom bar stays calm.
 * - `tone="health"` (Popover): emerald (<80% used), amber (80-89%), red (>=90%).
 */
export const UsageMiniBar: React.FC<{
  usedPercent: number;
  displayMode?: 'remaining' | 'used';
  tone?: 'plain' | 'health';
  className?: string;
}> = ({ usedPercent, displayMode = 'remaining', tone = 'plain', className = 'h-[5px] w-9' }) => {
  const clampedUsed = Math.min(100, Math.max(0, Math.round(usedPercent)));
  const shownWidth = displayMode === 'remaining' ? Math.max(0, 100 - clampedUsed) : clampedUsed;
  const fillClass =
    tone === 'plain'
      ? 'bg-fg-muted/55'
      : clampedUsed >= 90
        ? 'bg-task-failed'
        : clampedUsed >= 80
          ? 'bg-task-blocked'
          : 'bg-task-active';
  return (
    <span className={`inline-block shrink-0 overflow-hidden rounded-full bg-surface-2 ${className}`}>
      <span
        className={`block h-full rounded-full transition-all duration-300 ${fillClass}`}
        style={{ width: `${shownWidth}%` }}
      />
    </span>
  );
};

/** Dedicated Coding Agent Marks & Monogram Fallback */
export const OpenCodeGlyph: React.FC<{ size?: number; className?: string }> = ({ size = 14, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 512 512" fill="none" aria-hidden="true" className={`text-current ${className}`}>
    <path d="M320 224V352H192V224H320Z" fill="currentColor" fillOpacity="0.28" />
    <path fillRule="evenodd" clipRule="evenodd" d="M384 416H128V96H384V416ZM320 160H192V352H320V160Z" fill="currentColor" />
  </svg>
);

export const PiGlyph: React.FC<{ size?: number; className?: string }> = ({ size = 14, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 800 800" aria-hidden="true" className={`text-current ${className}`}>
    <path fill="currentColor" fillRule="evenodd" d="M165.29 165.29 H517.36 V400 H400 V517.36 H282.65 V634.72 H165.29 Z M282.65 282.65 V400 H400 V282.65 Z" />
    <path fill="currentColor" d="M517.36 400 H634.72 V634.72 H517.36 Z" />
  </svg>
);

export const OmpGlyph: React.FC<{ size?: number; className?: string }> = ({ size = 14, className = '' }) => {
  const gradId = `${React.useId().replace(/:/g, '')}-omp`;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="oklch(0.7 0.24 340)" />
          <stop offset=".5" stopColor="oklch(0.62 0.21 295)" />
          <stop offset="1" stopColor="oklch(0.81 0.14 200)" />
        </linearGradient>
      </defs>
      <path fill={`url(#${gradId})`} d="M10 14h44v9H43v33h-9V23h-9v22h-9V23H10z" />
    </svg>
  );
};

export const KiloGlyph: React.FC<{ size?: number; className?: string }> = ({ size = 14, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 512 512" fill="none" aria-hidden="true" style={{ borderRadius: 2 }} className={className}>
    <rect width="512" height="512" fill="#09090B" />
    <path d="M322 377H377V421H307.857L278 391.143V322H322V377ZM421 307.857L391.143 278H322V322L377 322V377H421V307.857ZM234 278H190V322H234V278ZM91 391.143L120.857 421H234V377H135V278H91V391.143ZM371.172 189.999V120.856L341.315 90.9995H278V135H327.172V189.999H278V233.999H421V189.999H371.172ZM135 91H91V233.999H135V184.5H190V233.999H234V184.5L190 140.5H135V91ZM234 91H190V140.5H234V91Z" fill="#FAF74F" />
  </svg>
);

export const CursorGlyph: React.FC<{ size?: number; className?: string }> = ({ size = 14, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={`text-current ${className}`}>
    <path d="M12 2L20.66 7V17L12 22L3.34 17V7L12 2Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    <path d="M12 12L20.5 7.1M12 12V21.8M12 12L3.5 7.1" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.55" />
    <path d="M8.5 9.5L15.5 12L11.5 13.5L10 17.5L8.5 9.5Z" fill="currentColor" />
  </svg>
);

export const AiderGlyph: React.FC<{ size?: number; className?: string }> = ({ size = 14, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" className={`text-current ${className}`}>
    <rect x="1.25" y="1.25" width="13.5" height="13.5" rx="3" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.2" />
    <path d="M5.2 11.5L8 4.3L10.8 11.5M6.1 9.3H9.9" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const AgentLetterIcon: React.FC<{ letter: string; size?: number; className?: string }> = ({
  letter,
  size = 14,
  className = '',
}) => (
  <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden="true" className={`text-current ${className}`}>
    <rect width="14" height="14" rx="3.2" fill="currentColor" fillOpacity="0.18" />
    <text
      x="7"
      y="10.3"
      textAnchor="middle"
      fontSize="8.3"
      fill="currentColor"
      fontWeight="700"
      fontFamily="system-ui, -apple-system, sans-serif"
    >
      {(Array.from(letter.trim())[0] || '?').toUpperCase()}
    </text>
  </svg>
);

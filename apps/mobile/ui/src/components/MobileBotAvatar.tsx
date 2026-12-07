import React from 'react';
import {
  isDarkTileHex,
  resolveMobileBotAvatar,
  type CustosOutfitId,
  type MobileWorkbenchId,
} from '@mobile-core/index';

const INK = '#1A2433';

const MobileOutfitSvg: React.FC<{ outfit: CustosOutfitId }> = ({ outfit }) => (
  <svg
    viewBox="0 0 256 256"
    fill="none"
    aria-hidden="true"
    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
  >
    {outfit === 'tie' && (
      <g stroke={INK} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round">
        <path d="M116 184 L140 184 L135 204 L121 204 Z" fill="#D93848" />
        <path d="M121 204 L135 204 L143 240 L128 250 L113 240 Z" fill="#E94555" />
        <circle cx="128" cy="218" r="4" fill="#F5C156" stroke="none" />
      </g>
    )}
    {outfit === 'detective' && (
      <g stroke={INK} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round">
        <path d="M56 54 Q128 8 200 54 Z" fill="#C9A26B" />
        <path d="M44 54 Q128 38 212 54 Q128 66 44 54 Z" fill="#A87E49" />
        <circle cx="204" cy="196" r="24" fill="#CBEFF7" fillOpacity="0.88" />
        <path d="M221 213 L242 234" strokeWidth="9" stroke="#9C6B3B" />
      </g>
    )}
    {outfit === 'hard-hat' && (
      <g stroke={INK} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round">
        <path d="M62 56 C62 18 194 18 194 56 Z" fill="#F5B82E" />
        <rect x="116" y="18" width="24" height="36" rx="8" fill="#FFD45E" />
        <path d="M46 56 Q128 46 210 56 Q204 68 128 64 Q52 68 46 56 Z" fill="#E09B18" />
      </g>
    )}
    {outfit === 'reviewer' && (
      <g stroke={INK} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round">
        <circle cx="96" cy="122" r="24" fill="#FFFFFF" fillOpacity="0.22" />
        <circle cx="160" cy="122" r="24" fill="#FFFFFF" fillOpacity="0.22" />
        <path d="M120 120 Q128 114 136 120" />
        <rect x="162" y="170" width="76" height="76" rx="10" fill="#FAF9F6" />
        <path d="M178 192 H222 M178 210 H214 M178 228 H206" stroke="#47D7A8" strokeWidth="6" />
      </g>
    )}
    {outfit === 'night-shift' && (
      <g stroke={INK} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round">
        <circle cx="128" cy="16" r="11" fill="#7DD3FC" />
        <path d="M64 56 C68 18 188 18 192 56 Z" fill="#334B72" />
        <rect x="56" y="46" width="144" height="20" rx="10" fill="#466494" />
      </g>
    )}
    {outfit === 'artist' && (
      <g stroke={INK} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round">
        <path d="M60 52 C52 24 148 8 194 38 C206 46 196 60 166 58 L72 58 Z" fill="#8B5CF6" />
        <path d="M192 228 L234 172" strokeWidth="10" stroke="#C08457" />
        <path d="M229 178 C236 164 248 164 244 178 C240 186 230 186 229 178 Z" fill="#47D7A8" strokeWidth="5" />
      </g>
    )}
    {outfit === 'scientist' && (
      <g stroke={INK} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round">
        <circle cx="96" cy="122" r="25" fill="#C4B5FD" fillOpacity="0.28" stroke="#6D4AFF" strokeWidth="8" />
        <circle cx="160" cy="122" r="25" fill="#C4B5FD" fillOpacity="0.28" stroke="#6D4AFF" strokeWidth="8" />
        <path d="M121 122 H135" />
      </g>
    )}
    {outfit === 'party' && (
      <g stroke={INK} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round">
        <path d="M88 54 L128 6 L168 54 Z" fill="#F472B6" />
        <path d="M100 38 L156 38" stroke="#F5C156" strokeWidth="7" />
        <circle cx="128" cy="10" r="8" fill="#F5C156" />
      </g>
    )}
    {outfit === 'security' && (
      <g stroke={INK} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round">
        <path d="M62 52 C66 20 190 20 194 52 Z" fill="#23324D" />
        <path d="M52 52 Q128 42 204 52 Q128 64 52 52 Z" fill="#182235" />
        <path d="M116 28 H140 V40 C140 48 128 53 128 53 C128 53 116 48 116 40 Z" fill="#47D7A8" strokeWidth="5" />
      </g>
    )}
  </svg>
);

export const MobileBotAvatar: React.FC<{
  botId: string;
  size?: number;
  rounded?: 'md' | 'full';
  isBoss?: boolean;
  remoteAvatar?: { mascot?: string | null; color?: string | null; outfit?: string | null } | null;
}> = ({ botId, size = 36, rounded = 'md', isBoss = false, remoteAvatar }) => {
  const spec = resolveMobileBotAvatar(botId, remoteAvatar);
  const darkTile = isDarkTileHex(spec.color);
  return (
    <span
      style={{
        position: 'relative',
        display: 'inline-flex',
        width: size,
        height: size,
        borderRadius: rounded === 'full' ? 999 : Math.max(8, Math.round(size * 0.24)),
        backgroundColor: spec.color,
        overflow: 'hidden',
        flexShrink: 0,
        boxShadow: isBoss ? '0 0 0 1.5px rgba(245, 193, 86, 0.72)' : '0 0 0 1px rgba(255,255,255,0.08)',
      }}
    >
      {darkTile && (
        <img
          src={`/custos-mascots/${spec.mascot}-rim.webp`}
          alt=""
          draggable={false}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', padding: '5%' }}
        />
      )}
      <img
        src={`/custos-mascots/${spec.mascot}.webp`}
        alt=""
        draggable={false}
        style={{ position: 'relative', width: '100%', height: '100%', objectFit: 'contain', padding: '5%' }}
      />
      {spec.outfit && (
        <span style={{ position: 'absolute', inset: '5%', pointerEvents: 'none' }}>
          <MobileOutfitSvg outfit={spec.outfit} />
        </span>
      )}
    </span>
  );
};

export const WorkbenchOwlImage: React.FC<{ workbench: MobileWorkbenchId; size?: number }> = ({
  workbench,
  size = 24,
}) => {
  const src =
    workbench === 'coding'
      ? '/assets/owl-coding.png'
      : workbench === 'research'
        ? '/assets/owl-research.png'
        : workbench === 'quant'
          ? '/assets/owl-quant.png'
          : '/assets/owl-copilot.png';
  return (
    <img
      src={src}
      alt=""
      draggable={false}
      width={size}
      height={size}
      style={{ width: size, height: size, objectFit: 'contain', flexShrink: 0 }}
    />
  );
};

/** Overlapping avatar stack for Group Rooms. */
export const MobileBotFaceStack: React.FC<{ memberIds: string[]; size?: number }> = ({
  memberIds,
  size = 26,
}) => {
  const visible = memberIds.length > 0 ? memberIds.slice(0, 3) : ['boss'];
  const extra = Math.max(0, memberIds.length - 3);
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
      {visible.map((id, idx) => (
        <span
          key={id}
          style={{
            marginLeft: idx === 0 ? 0 : -7,
            borderRadius: 999,
            boxShadow: '0 0 0 2px var(--surface-1)',
            display: 'inline-flex',
          }}
        >
          <MobileBotAvatar botId={id} size={size} rounded="full" />
        </span>
      ))}
      {extra > 0 && (
        <span
          className="mob-mono"
          style={{
            marginLeft: -6,
            width: size,
            height: size,
            borderRadius: 999,
            background: 'var(--surface-3)',
            color: 'var(--fg-muted)',
            fontSize: 10,
            fontWeight: 700,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 0 0 2px var(--surface-1)',
          }}
        >
          +{extra}
        </span>
      )}
    </span>
  );
};

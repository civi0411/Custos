import React from 'react';

export const BOT_OUTFITS = [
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

export type BotOutfitId = (typeof BOT_OUTFITS)[number];

const INK = '#1A2433';

/**
 * 100% original flat-vector Custos role outfits aligned to the standardized
 * 256x256 Custos mascot canvas (head crown ~y=38, eyes ~y=118, chest ~y=184).
 */
export const BotOutfitOverlay: React.FC<{ outfit: BotOutfitId; className?: string }> = ({
  outfit,
  className = 'pointer-events-none absolute inset-0 h-full w-full',
}) => {
  return (
    <svg
      viewBox="0 0 256 256"
      fill="none"
      aria-hidden="true"
      className={className}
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
          <circle cx="128" cy="24" r="7" fill="#A87E49" />
          <circle cx="204" cy="196" r="24" fill="#CBEFF7" fillOpacity="0.88" />
          <path d="M221 213 L242 234" strokeWidth="10" stroke="#9C6B3B" />
          <path d="M221 213 L242 234" strokeWidth="5" stroke={INK} />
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
          <path d="M58 118 L72 120 M184 120 L198 118" />
          <rect x="162" y="170" width="76" height="76" rx="10" fill="#FAF9F6" />
          <path d="M178 192 H222 M178 210 H214 M178 228 H206" stroke="#47D7A8" strokeWidth="6" />
        </g>
      )}

      {outfit === 'night-shift' && (
        <g stroke={INK} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round">
          <circle cx="128" cy="16" r="11" fill="#7DD3FC" />
          <path d="M64 56 C68 18 188 18 192 56 Z" fill="#334B72" />
          <rect x="56" y="46" width="144" height="20" rx="10" fill="#466494" />
          <path d="M125 51 A7 7 0 1 0 135 61 A5.5 5.5 0 1 1 125 51 Z" fill="#F5C156" stroke="none" />
        </g>
      )}

      {outfit === 'artist' && (
        <g stroke={INK} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round">
          <path d="M60 52 C52 24 148 8 194 38 C206 46 196 60 166 58 L72 58 Z" fill="#8B5CF6" />
          <path d="M124 22 L130 11" strokeWidth="7" />
          <path d="M192 228 L234 172" strokeWidth="10" stroke="#C08457" />
          <path d="M229 178 C236 164 248 164 244 178 C240 186 230 186 229 178 Z" fill="#47D7A8" strokeWidth="5" />
        </g>
      )}

      {outfit === 'scientist' && (
        <g stroke={INK} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round">
          <circle cx="96" cy="122" r="25" fill="#C4B5FD" fillOpacity="0.28" stroke="#6D4AFF" strokeWidth="8" />
          <circle cx="160" cy="122" r="25" fill="#C4B5FD" fillOpacity="0.28" stroke="#6D4AFF" strokeWidth="8" />
          <circle cx="96" cy="122" r="25" stroke={INK} strokeWidth="4" />
          <circle cx="160" cy="122" r="25" stroke={INK} strokeWidth="4" />
          <path d="M121 122 H135" />
          <path d="M192 174 H216 L212 194 L232 230 C235 236 231 244 223 244 H185 C177 244 173 236 176 230 L196 194 Z" fill="#EDE9FE" />
          <path d="M185 220 H223 L228 232 C230 236 227 240 222 240 H186 C181 240 178 236 180 232 Z" fill="#8B5CF6" stroke="none" />
        </g>
      )}

      {outfit === 'party' && (
        <g stroke={INK} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round">
          <path d="M88 54 L128 6 L168 54 Z" fill="#F472B6" />
          <path d="M100 38 L156 38" stroke="#F5C156" strokeWidth="7" />
          <circle cx="128" cy="10" r="8" fill="#F5C156" />
          <circle cx="54" cy="34" r="5" fill="#47D7A8" stroke="none" />
          <circle cx="204" cy="30" r="5" fill="#7DD3FC" stroke="none" />
          <circle cx="216" cy="64" r="4" fill="#F5C156" stroke="none" />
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
};

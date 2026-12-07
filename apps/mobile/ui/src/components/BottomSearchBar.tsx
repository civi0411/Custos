import React from 'react';
import { CloseIcon, PlusIcon, SearchIcon, SlidersIcon } from './MobileIcons';

/**
 * Thumb-Zone Bottom Search Bar:
 * [ Filter / Options ] [ 🔍 Search input (16px) ] [ + Primary Action ]
 * Placed directly above the bottom tab bar where the user's thumb naturally rests.
 */
export const BottomSearchBar: React.FC<{
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  filterBadge?: number;
  onPressFilter?: () => void;
  primaryLabel?: string;
  onPressPrimary?: () => void;
}> = ({
  value,
  onChange,
  placeholder = 'Search…',
  filterBadge = 0,
  onPressFilter,
  primaryLabel,
  onPressPrimary,
}) => {
  return (
    <div className="mob-bottom-search">
      {onPressFilter && (
        <button
          type="button"
          aria-label="Filter options"
          onClick={onPressFilter}
          className="mob-btn"
          style={{ position: 'relative', minHeight: 38, width: 38, padding: 0, flexShrink: 0 }}
        >
          <SlidersIcon size={16} />
          {filterBadge > 0 && (
            <span
              style={{
                position: 'absolute',
                top: -4,
                right: -4,
                minWidth: 15,
                height: 15,
                borderRadius: 999,
                background: 'var(--accent)',
                color: '#101412',
                fontSize: 9.5,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {filterBadge}
            </span>
          )}
        </button>
      )}

      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          alignItems: 'center',
          gap: 7,
          background: 'var(--surface-1)',
          border: '1px solid var(--border-default)',
          borderRadius: 11,
          padding: '0 10px',
          height: 38,
        }}
      >
        <SearchIcon size={15} color="var(--fg-muted)" />
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          style={{
            flex: 1,
            minWidth: 0,
            border: 0,
            background: 'transparent',
            outline: 'none',
            fontSize: 16,
            color: 'var(--fg-editor)',
          }}
        />
        {value && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => onChange('')}
            style={{ border: 0, background: 'transparent', padding: 2, cursor: 'pointer', color: 'var(--fg-muted)', display: 'inline-flex' }}
          >
            <CloseIcon size={14} />
          </button>
        )}
      </div>

      {onPressPrimary && (
        <button
          type="button"
          aria-label={primaryLabel || 'New'}
          onClick={onPressPrimary}
          className="mob-btn mob-btn-primary"
          style={{ minHeight: 38, padding: primaryLabel ? '0 12px' : 0, width: primaryLabel ? undefined : 38, flexShrink: 0 }}
        >
          <PlusIcon size={16} />
          {primaryLabel && <span style={{ fontSize: 12.5 }}>{primaryLabel}</span>}
        </button>
      )}
    </div>
  );
};

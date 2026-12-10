import React, { useState } from 'react';
import { CloseIcon, PlusIcon, SearchIcon, SlidersIcon } from './MobileIcons';

/**
 * Floating Thumb-Zone Pill Search Bar over a soft gradient fade:
 * [ Filter? ] [ Full-pill search field (44px) ] [ Round + Action / Close ]
 */
export const BottomSearchBar: React.FC<{
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  filterBadge?: number;
  onPressFilter?: () => void;
  primaryLabel?: string;
  onPressPrimary?: () => void;
  safeBottom?: boolean;
}> = ({
  value,
  onChange,
  placeholder = 'Search…',
  filterBadge = 0,
  onPressFilter,
  primaryLabel,
  onPressPrimary,
  safeBottom = false,
}) => {
  const [focused, setFocused] = useState(false);
  const searching = focused || value.trim().length > 0;

  return (
    <div
      className="mob-bottom-search"
      data-sheet={safeBottom ? 'true' : undefined}
      style={
        safeBottom
          ? { paddingBottom: 'calc(12px + env(safe-area-inset-bottom, 0px))' }
          : undefined
      }
    >
      <div className="mob-bottom-search-row">
        {onPressFilter && !searching && (
          <button
            type="button"
            aria-label="Filter options"
            onClick={onPressFilter}
            style={{
              position: 'relative',
              width: 44,
              height: 44,
              borderRadius: 999,
              border: '0.5px solid var(--border-default)',
              background: 'var(--surface-2)',
              color: 'var(--fg-editor)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <SlidersIcon size={17} />
            {filterBadge > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: -3,
                  right: -3,
                  minWidth: 18,
                  height: 18,
                  borderRadius: 999,
                  background: 'var(--accent)',
                  color: '#101412',
                  fontSize: 10.5,
                  fontWeight: 750,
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
            height: 44,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: 'var(--surface-2)',
            border: `0.5px solid ${focused ? 'var(--accent)' : 'var(--border-default)'}`,
            borderRadius: 999,
            padding: '0 14px',
            boxShadow: '0 4px 16px rgba(0, 0, 0, 0.16)',
            transition: 'border-color 140ms ease',
          }}
        >
          <SearchIcon size={16} color="var(--fg-muted)" />
          <input
            type="text"
            value={value}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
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
        </div>

        {searching ? (
          <button
            type="button"
            aria-label="Clear search"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChange('');
              setFocused(false);
            }}
            style={{
              width: 44,
              height: 44,
              borderRadius: 999,
              border: '0.5px solid var(--border-default)',
              background: 'var(--surface-2)',
              color: 'var(--fg-editor)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <CloseIcon size={17} />
          </button>
        ) : onPressPrimary ? (
          <button
            type="button"
            aria-label={primaryLabel || 'New'}
            onClick={onPressPrimary}
            className="mob-btn-primary"
            style={{
              width: 44,
              height: 44,
              borderRadius: 999,
              border: 0,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
              boxShadow: '0 6px 18px rgba(0, 0, 0, 0.25)',
            }}
          >
            <PlusIcon size={20} />
          </button>
        ) : null}
      </div>
    </div>
  );
};

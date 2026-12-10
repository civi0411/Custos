import React, { useState } from 'react';
import type {
  BlackboardArtifactSummary,
  MemoryFactItem,
  MobilePersona,
  PersonaInboxItem,
  PersonaThread,
} from '@mobile-core/index';
import { MobileBotAvatar } from '../components/MobileBotAvatar';
import { CheckIcon, CloseIcon, PlusIcon } from '../components/MobileIcons';

export const BlackboardArtifactList: React.FC<{
  artifacts: BlackboardArtifactSummary[];
}> = ({ artifacts }) => {
  if (artifacts.length === 0) {
    return (
      <div className="mob-card" style={{ textAlign: 'center', padding: 20, color: 'var(--fg-muted)', fontSize: 13 }}>
        No shared blackboard artifacts yet.
      </div>
    );
  }
  return (
    <div className="mob-group">
      {artifacts.map((art) => (
        <div key={art.id} className="mob-row-static" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 5 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <span style={{ fontSize: 13.5, fontWeight: 650 }}>{art.title}</span>
            <span className="mob-chip" style={{ color: 'var(--accent)', borderColor: 'var(--accent)' }}>
              {art.kind}
            </span>
          </div>
          {art.summary && (
            <div style={{ fontSize: 12.5, color: 'var(--fg-subtle)', lineHeight: 1.45 }}>
              {art.summary}
            </div>
          )}
          {art.authorPersonaId && (
            <div className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
              @{art.authorPersonaId}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

export const BlackboardSheetModal: React.FC<{
  title: string;
  artifacts: BlackboardArtifactSummary[];
  onClose: () => void;
}> = ({ title, artifacts, onClose }) => (
  <div className="mob-sheet-backdrop" onClick={onClose}>
    <div
      className="mob-sheet"
      style={{ maxHeight: '84dvh', display: 'flex', flexDirection: 'column', gap: 12 }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="mob-grabber" />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div>
          <div style={{ fontSize: 16, fontWeight: 700 }}>Shared Blackboard</div>
          <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{title}</div>
        </div>
        <button type="button" aria-label="Close blackboard" onClick={onClose} className="mob-icon-btn">
          <CloseIcon size={18} />
        </button>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <BlackboardArtifactList artifacts={artifacts} />
      </div>
    </div>
  </div>
);

export const BotInspectorDrawer: React.FC<{
  persona: MobilePersona;
  items: PersonaInboxItem[];
  threads: PersonaThread[];
  activeThreadId?: string;
  memories: MemoryFactItem[];
  artifacts?: BlackboardArtifactSummary[];
  onClose: () => void;
  onResolveItem: (
    itemId: string,
    decision: string,
    label: string,
    selectedOptions?: string[],
  ) => Promise<void>;
  onBatchApprove?: (itemIds: string[]) => Promise<void>;
  onSelectThread: (thread: PersonaThread) => Promise<void>;
  onCreateThread: (topicTitle: string) => Promise<void>;
  onToggleEnabled: (nextEnabled: boolean) => Promise<void>;
}> = ({
  persona,
  items,
  threads,
  activeThreadId,
  memories,
  artifacts = [],
  onClose,
  onResolveItem,
  onBatchApprove,
  onSelectThread,
  onCreateThread,
  onToggleEnabled,
}) => {
  const [tab, setTab] = useState<'items' | 'threads' | 'memory' | 'board'>('items');
  const [topicDraft, setTopicDraft] = useState('');

  const needsYouItems = items.filter((i) => i.bucket === 'needs_you');
  const workingItems = items.filter((i) => i.bucket === 'working');
  const upNextItems = items.filter((i) => i.bucket === 'up_next');
  const handledItems = items.filter((i) => i.bucket === 'handled');

  const submitNewThread = (e: React.FormEvent) => {
    e.preventDefault();
    const title = topicDraft.trim() || `Topic ${threads.length + 1}`;
    setTopicDraft('');
    void onCreateThread(title);
  };

  return (
    <div className="mob-sheet-backdrop" onClick={onClose}>
      <div
        className="mob-sheet"
        style={{ height: '88dvh', maxHeight: '88dvh', display: 'flex', flexDirection: 'column', gap: 12 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mob-grabber" />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <MobileBotAvatar
              botId={persona.id}
              isBoss={persona.roleTier === 'boss'}
              remoteAvatar={persona.avatar}
              size={34}
            />
            <div>
              <div style={{ fontSize: 15.5, fontWeight: 700 }}>{persona.name}</div>
              <div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>{persona.roleTitle}</div>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close bot panel"
            onClick={onClose}
            className="mob-icon-btn"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <div className="mob-segmented">
          {(
            [
              { id: 'items', label: items.length > 0 ? `Items (${items.length})` : 'Items' },
              { id: 'threads', label: threads.length > 0 ? `Topics (${threads.length})` : 'Topics' },
              { id: 'memory', label: memories.length > 0 ? `Memory (${memories.length})` : 'Memory' },
              { id: 'board', label: artifacts.length > 0 ? `Board (${artifacts.length})` : 'Board' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              data-active={tab === t.id}
              onClick={() => setTab(t.id)}
              className="mob-seg-btn"
              style={{ fontSize: 11.5 }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tab === 'items' && (
            <>
              {needsYouItems.length >= 2 && onBatchApprove && (
                <button
                  type="button"
                  onClick={() => void onBatchApprove(needsYouItems.map((i) => i.id))}
                  className="mob-btn mob-btn-primary"
                  style={{ width: '100%' }}
                >
                  <CheckIcon size={15} />
                  <span>Approve All ({needsYouItems.length})</span>
                </button>
              )}
              {[
                { label: 'Needs You', rows: needsYouItems, color: 'var(--task-blocked)' },
                { label: 'In Progress', rows: workingItems, color: 'var(--accent)' },
                { label: 'Up Next', rows: upNextItems, color: 'var(--wb-copilot)' },
                { label: 'Closed', rows: handledItems.slice(0, 8), color: 'var(--fg-muted)' },
              ].map(
                (sec) =>
                  sec.rows.length > 0 && (
                    <div key={sec.label} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <span className="mob-section-label" style={{ color: sec.color }}>
                        {sec.label} ({sec.rows.length})
                      </span>
                      <div className="mob-group">
                        {sec.rows.map((it) => (
                          <div key={it.id} className="mob-row-static" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 7 }}>
                            <div style={{ fontSize: 13.5, fontWeight: 650 }}>{it.title}</div>
                            {(it.questionPrompt || it.body) && (
                              <div style={{ fontSize: 12, color: 'var(--fg-subtle)', lineHeight: 1.45 }}>
                                {it.questionPrompt || it.body}
                              </div>
                            )}
                            {it.bucket === 'needs_you' && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                {(it.options.length > 0
                                  ? it.options
                                  : [
                                      { id: 'approve', label: 'Approve' },
                                      { id: 'dismiss', label: 'Dismiss' },
                                    ]
                                ).map((opt) => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => {
                                      const idLower = opt.id.trim().toLowerCase();
                                      const decision = [
                                        'approve',
                                        'skip',
                                        'dismiss',
                                        'accept',
                                        'reject',
                                        'start',
                                      ].includes(idLower)
                                        ? idLower
                                        : 'answer';
                                      void onResolveItem(
                                        it.id,
                                        decision,
                                        opt.label,
                                        decision === 'answer'
                                          ? [opt.id]
                                          : it.options.length > 0
                                            ? [opt.id]
                                            : undefined,
                                      );
                                    }}
                                    className="mob-btn"
                                    style={{ minHeight: 36, fontSize: 12 }}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ),
              )}
              {items.length === 0 && (
                <div className="mob-card" style={{ textAlign: 'center', padding: 22, color: 'var(--fg-muted)', fontSize: 13 }}>
                  No items
                </div>
              )}
            </>
          )}

          {tab === 'threads' && (
            <>
              <form onSubmit={submitNewThread} style={{ display: 'flex', gap: 7 }}>
                <input
                  type="text"
                  className="mob-input"
                  placeholder={`Topic title (e.g. Topic ${threads.length + 1})…`}
                  value={topicDraft}
                  onChange={(e) => setTopicDraft(e.target.value)}
                  style={{ fontSize: 16, flex: 1 }}
                />
                <button type="submit" className="mob-btn mob-btn-primary" style={{ flexShrink: 0 }}>
                  <PlusIcon size={15} /> Create
                </button>
              </form>
              <div className="mob-group">
                {threads.map((th) => (
                  <button
                    key={th.id}
                    type="button"
                    onClick={() => void onSelectThread(th)}
                    className="mob-row"
                    style={{ justifyContent: 'space-between' }}
                  >
                    <div>
                      <div style={{ fontSize: 13.5, fontWeight: 650 }}>{th.title}</div>
                      {th.isHome && (
                        <div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>Home</div>
                      )}
                    </div>
                    {activeThreadId === th.id && <CheckIcon size={15} color="var(--accent)" />}
                  </button>
                ))}
              </div>
            </>
          )}

          {tab === 'memory' && (
            <>
              <div className="mob-group">
                <div className="mob-row-static" style={{ justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 650 }}>Bot Status</div>
                    <div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>
                      {persona.enabled ? 'Active & listening' : 'Paused'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onToggleEnabled(!persona.enabled)}
                    className="mob-btn"
                  >
                    {persona.enabled ? 'Pause' : 'Resume'}
                  </button>
                </div>
              </div>
              {memories.length === 0 ? (
                <div className="mob-card" style={{ textAlign: 'center', padding: 20, color: 'var(--fg-muted)', fontSize: 13 }}>
                  No memories yet.
                </div>
              ) : (
                <div className="mob-group">
                  {memories.map((m) => (
                    <div key={m.id} className="mob-row-static" style={{ fontSize: 13, lineHeight: 1.45 }}>
                      {m.content}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'board' && <BlackboardArtifactList artifacts={artifacts} />}
        </div>
      </div>
    </div>
  );
};

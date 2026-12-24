import React from 'react';
import { Crown, Hash, ArrowUpRight } from 'lucide-react';
import { BotAvatar, BotGroupFaces } from './BotAvatar';

export interface BotRoomEmptyStateProps {
  mode: 'persona' | 'room';
  isBoss: boolean;
  target: any;
  personas: any[];
  roomMembers: any[];
  onSelectTarget?: (type: 'persona' | 'room', id: string) => void;
  onPrefillPrompt: (text: string) => void;
  onInsertMention: (botId: string) => void;
}

const BOSS_STARTERS = [
  'Audit active workspace changes and verify with tests',
  'Summarize all pending Needs You approvals across the team',
  'Review strategy metrics and run a lookahead bias check',
] as const;

function formatAutonomy(level?: string): string {
  if (level === 'l2_collaborator') return 'Auto-run safe';
  if (level === 'l3_consultant') return 'Suggest only';
  return 'Ask before changes';
}

/**
 * Mode-specific orientation view inside `/bots` so Boss (Orchestrator),
 * Specialist Bots (1-on-1 Experts), and Group Rooms (War Rooms) have
 * unmistakable roles, trust boundaries, and interaction affordances.
 */
export const BotRoomEmptyState: React.FC<BotRoomEmptyStateProps> = ({
  mode,
  isBoss,
  target,
  personas,
  roomMembers,
  onPrefillPrompt,
  onInsertMention,
}) => {
  if (mode === 'room') {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-10 px-4 text-center max-w-lg mx-auto">
        <BotGroupFaces memberIds={target.member_persona_ids ?? []} size={34} />
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-fg-editor">
            <Hash className="size-3.5 text-fg-muted" />
            <span>{target.title}</span>
          </div>
          <p className="text-[11px] text-fg-muted leading-relaxed">
            Mention a teammate with <span className="font-mono text-fg-editor">@</span> to bring them in.
          </p>
        </div>

        {roomMembers.length > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
            {roomMembers.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onInsertMention(m.id)}
                title={`Mention @${m.id}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface-1 px-2.5 py-1 text-[11px] text-fg-editor hover:bg-surface-2 transition cursor-pointer"
              >
                <BotAvatar botId={m.id} config={m.avatar} size={16} rounded="full" />
                <span className="font-mono text-[10.5px]">@{m.id}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (isBoss) {
    return (
      <div className="flex flex-col items-center justify-center gap-3.5 py-10 px-4 text-center max-w-lg mx-auto">
        <BotAvatar botId={target.id} config={target.avatar} isBoss size={52} />
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-fg-editor">
            <Crown className="size-3.5 text-workbench-accent" />
            <span>{target.name}</span>
          </div>
          <p className="text-[11px] text-fg-muted leading-relaxed">
            Chief of Staff · Coordinates tasks and approvals across your team.
          </p>
        </div>

        {/* Cross-workbench starter prompts only when specialist bots exist */}
        {personas.filter((p) => p.id !== target.id && p.role_tier !== 'boss').length > 0 && (
          <div className="w-full space-y-1.5">
            {BOSS_STARTERS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => onPrefillPrompt(prompt)}
                className="flex w-full items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-1/60 px-3 py-1.5 text-left text-[11px] text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
              >
                <span className="truncate">{prompt}</span>
                <ArrowUpRight className="size-3 shrink-0 opacity-60" />
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Specialist Bot (1-on-1 Dedicated Expert)
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-10 px-4 text-center max-w-md mx-auto">
      <BotAvatar botId={target.id} config={target.avatar} size={48} badge={!target.enabled ? 'paused' : null} />
      <div className="space-y-1">
        <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-fg-editor">
          <span>{target.name}</span>
          <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] text-fg-muted">
            {target.default_workbench}
          </span>
        </div>
        <div className="text-[11px] text-fg-subtle">
          {formatAutonomy(target.autonomy_level)}
        </div>
      </div>
    </div>
  );
};

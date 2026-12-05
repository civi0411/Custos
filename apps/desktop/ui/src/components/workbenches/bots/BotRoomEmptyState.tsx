import React from 'react';
import { Crown, ShieldCheck, Hash, ArrowUpRight } from 'lucide-react';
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
  onSelectTarget,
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
            <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-fg-muted">
              War Room
            </span>
          </div>
          <p className="text-[11px] text-fg-muted leading-relaxed">
            Lurk-until-mentioned: Bots read room context passively and only reply when addressed with{' '}
            <span className="font-mono text-fg-editor">@bot_id</span> (max 4 handoffs per turn).
          </p>
        </div>

        {roomMembers.length > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
            {roomMembers.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onInsertMention(m.id)}
                title={`Mention @${m.id} in composer`}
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
    const specialists = personas.filter(
      (p) => p.id !== target.id && p.role_tier !== 'boss' && p.enabled !== false,
    );
    return (
      <div className="flex flex-col items-center justify-center gap-3.5 py-10 px-4 text-center max-w-lg mx-auto">
        <BotAvatar botId={target.id} config={target.avatar} isBoss size={52} />
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-fg-editor">
            <Crown className="size-3.5 text-emerald-500 dark:text-amber-400" />
            <span>{target.name}</span>
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-emerald-600 dark:bg-amber-400/15 dark:text-amber-300">
              Chief of Staff
            </span>
          </div>
          <p className="text-[11px] text-fg-muted leading-relaxed">
            Answers simple asks directly, delegates parallel cross-workbench work to your specialist Bots,
            verifies outputs with deterministic Rust oracles, and batches approvals in Boss Command.
          </p>
        </div>

        {/* Live Specialist Team Roster */}
        <div className="w-full rounded-xl border border-border-subtle bg-surface-1/70 p-2.5 text-left space-y-2">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
            <span>Available Team ({specialists.length})</span>
            <span className="font-mono text-[9.5px]">{formatAutonomy(target.autonomy_level)} · 4 Workbenches</span>
          </div>
          {specialists.length === 0 ? (
            <p className="text-[11px] text-fg-muted">
              No specialist Bots enabled yet. Click <strong>+</strong> in the left roster to create one.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {specialists.map((bot) => (
                <button
                  key={bot.id}
                  type="button"
                  onClick={() => onSelectTarget?.('persona', bot.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-0 px-2 py-1 text-[10.5px] text-fg-editor hover:bg-surface-2 transition cursor-pointer"
                >
                  <BotAvatar botId={bot.id} config={bot.avatar} size={16} rounded="full" />
                  <span>{bot.name}</span>
                  <span className="font-mono text-[9px] text-fg-subtle">{bot.default_workbench}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Cross-workbench starter prompts (prefill only, never auto-execute) */}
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
      </div>
    );
  }

  // Specialist Bot (1-on-1 Dedicated Expert)
  const caps: string[] = Array.isArray(target?.acts_for?.allowed_capabilities)
    ? target.acts_for.allowed_capabilities
    : ['fs_read'];
  const risk = String(target?.acts_for?.max_autonomous_risk ?? 'low');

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
        <div className="text-[10.5px] font-mono text-fg-subtle">
          @{target.id} · {formatAutonomy(target.autonomy_level)} · max risk: {risk}
        </div>
      </div>

      {target.sovereign_instructions && (
        <div className="w-full rounded-xl border border-border-subtle bg-surface-1/70 px-3 py-2 text-left text-[11px] text-fg-muted leading-relaxed">
          {target.sovereign_instructions}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-[10px] text-fg-subtle">
          <ShieldCheck className="size-3" />
          Capabilities:
        </span>
        {caps.map((cap) => (
          <span key={cap} className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] text-fg-muted">
            {cap}
          </span>
        ))}
      </div>
    </div>
  );
};

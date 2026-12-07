import React from 'react';
import { Plus } from 'lucide-react';
import { BotAvatar } from './BotAvatar';

export const BotsStarterGrid: React.FC<{
  templates: any[];
  onQuickCreate: (tpl: any) => void;
  onCustomCreate: () => void;
}> = ({ templates, onQuickCreate, onCustomCreate }) => (
  <div className="flex h-full min-h-0 flex-col items-center justify-center overflow-y-auto bg-canvas p-6">
    <div className="w-full max-w-2xl space-y-5 text-center">
      <div className="mx-auto flex justify-center -space-x-2">
        <BotAvatar botId="pr-guardian" size={40} rounded="full" className="ring-2 ring-canvas" />
        <BotAvatar botId="paper-analyst" size={40} rounded="full" className="ring-2 ring-canvas" />
        <BotAvatar botId="alpha-scout" size={40} rounded="full" className="ring-2 ring-canvas" />
      </div>
      <div>
        <h2 className="text-sm font-semibold text-fg-editor">Add a Specialist Bot</h2>
        <p className="mt-1 text-xs text-fg-muted">
          Each Bot owns one focused specialty and spawns isolated workers across any matching project.
        </p>
      </div>
      {templates.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
          {templates.slice(0, 6).map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => onQuickCreate(tpl)}
              className="flex items-start gap-2.5 rounded-xl border border-border-subtle bg-surface-1 p-3 hover:border-border-emphasis hover:bg-surface-2 transition cursor-pointer"
            >
              <BotAvatar botId={tpl.id} size={28} />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-fg-editor">{tpl.name}</span>
                  <span className="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9px] text-fg-muted">
                    {tpl.workbench}
                  </span>
                </div>
                <p className="line-clamp-2 text-[11px] text-fg-muted">{tpl.does || tpl.description}</p>
                {tpl.example && (
                  <p className="line-clamp-1 rounded bg-surface-2/70 px-1.5 py-0.5 font-mono text-[9.5px] text-fg-subtle">
                    “{tpl.example}”
                  </p>
                )}
              </div>
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={onCustomCreate}
        className="inline-flex items-center gap-1.5 rounded-lg bg-workbench-accent px-3.5 py-1.5 text-xs font-medium text-on-accent hover:opacity-90 cursor-pointer"
      >
        <Plus className="size-3.5" />
        Create Custom Bot
      </button>
    </div>
  </div>
);

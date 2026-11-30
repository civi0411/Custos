import { useState } from 'react';
import { Sparkles, Save, X } from 'lucide-react';

export interface BotEditorProps {
  templates: any[];
  initialPersona?: any | null;
  onSave: (profile: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
}

export function BotEditor({ templates, initialPersona, onSave, onCancel }: BotEditorProps) {
  const [id, setId] = useState<string>(initialPersona?.id ?? '');
  const [name, setName] = useState<string>(initialPersona?.name ?? '');
  const [role, setRole] = useState<string>(initialPersona?.role ?? '');
  const [workbench, setWorkbench] = useState<string>(
    initialPersona?.default_workbench ?? 'coding'
  );
  const [instructions, setInstructions] = useState<string>(
    initialPersona?.sovereign_instructions ?? ''
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const applyTemplate = (tpl: any) => {
    setId(tpl.id);
    setName(tpl.name);
    setRole(tpl.role);
    setWorkbench(tpl.workbench ?? 'coding');
    setInstructions(tpl.sovereign_instructions ?? '');
    setSaveError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id.trim() || !name.trim()) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave({
        id: id.trim(),
        name: name.trim(),
        role: role.trim() || 'Super-Bot',
        default_workbench: workbench,
        memory_scope: `persona:${id.trim()}`,
        allowed_triggers: { type: 'owner_only' },
        acts_for: {
          allowed_workbenches: [workbench],
          allowed_capabilities: ['fs_read'],
          max_autonomous_risk: 'low',
          require_biometric_for_mutations: true,
          allow_mobile_dispatch: true,
        },
        sovereign_instructions: instructions,
        look_around_job_id: null,
        max_up_next_items: 5,
        enabled: true,
      });
    } catch (err) {
      setSaveError(String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-5 overflow-y-auto h-full text-neutral-100">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-semibold">
          {initialPersona ? `Edit ${initialPersona.name}` : 'Create Super-Bot'}
        </h2>
        <button type="button" onClick={onCancel} className="p-1 text-fg-muted hover:text-neutral-100">
          <X className="w-4 h-4" />
        </button>
      </div>

      {saveError && (
        <div className="mb-3 px-3 py-2 rounded border border-rose-500/40 bg-rose-500/10 text-xs text-rose-300">
          {saveError}
        </div>
      )}

      {!initialPersona && templates.length > 0 && (
        <div className="mb-5">
          <div className="text-[11px] font-medium text-fg-muted mb-2 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            Starter Templates
          </div>
          <div className="grid grid-cols-2 gap-2">
            {templates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => applyTemplate(tpl)}
                className={`text-left p-2.5 rounded border text-xs transition-colors ${
                  id === tpl.id
                    ? 'border-emerald-500 bg-white/10'
                    : 'border-border-subtle bg-white/[0.02] hover:bg-white/5'
                }`}
              >
                <div className="font-medium text-neutral-100">{tpl.name}</div>
                <div className="text-[11px] text-fg-muted line-clamp-2 mt-0.5">
                  {tpl.description}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3 max-w-xl">
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs">
            <span className="text-fg-muted">Bot ID</span>
            <input
              value={id}
              onChange={(e) => setId(e.target.value)}
              disabled={Boolean(initialPersona)}
              placeholder="pr-guardian"
              className="mt-1 w-full px-2.5 py-1.5 rounded bg-white/5 border border-border-subtle text-neutral-100 text-xs"
              required
            />
          </label>
          <label className="block text-xs">
            <span className="text-fg-muted">Display Name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="PR & Diff Guardian"
              className="mt-1 w-full px-2.5 py-1.5 rounded bg-white/5 border border-border-subtle text-neutral-100 text-xs"
              required
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs">
            <span className="text-fg-muted">Role</span>
            <input
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="Code Reviewer"
              className="mt-1 w-full px-2.5 py-1.5 rounded bg-white/5 border border-border-subtle text-neutral-100 text-xs"
            />
          </label>
          <label className="block text-xs">
            <span className="text-fg-muted">Default Workbench</span>
            <select
              value={workbench}
              onChange={(e) => setWorkbench(e.target.value)}
              className="mt-1 w-full px-2.5 py-1.5 rounded bg-neutral-900 border border-border-subtle text-neutral-100 text-xs"
            >
              <option value="coding">Coding</option>
              <option value="research">Research</option>
              <option value="assistant">Assistant</option>
              <option value="quant">Quant</option>
            </select>
          </label>
        </div>

        <label className="block text-xs">
          <span className="text-fg-muted">Sovereign Instructions</span>
          <textarea
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            rows={4}
            placeholder="Always run cargo test before approving..."
            className="mt-1 w-full px-2.5 py-1.5 rounded bg-white/5 border border-border-subtle text-neutral-100 text-xs font-mono"
          />
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded border border-border-subtle text-xs text-neutral-300 hover:bg-white/5"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Bot'}
          </button>
        </div>
      </form>
    </div>
  );
}

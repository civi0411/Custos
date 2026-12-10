import { useEffect, useMemo, useState } from 'react';
import { Sparkles, Save, X } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { CollapsibleSection } from '@/components/common/CollapsibleSection';
import { useAppContext } from '@/context/AppContext';
import { canonicalWorkbenchId, getActiveContributions } from '@/components/workbenches/registry';
import type { LocalModelDescriptor } from '@/types/domain';
import {
  BOT_AVATAR_COLORS,
  BOT_MASCOT_IDS,
  BOT_OUTFITS,
  BotAvatar,
  getBotAvatarConfig,
  saveBotAvatarConfig,
} from './BotAvatar';

export interface BotEditorProps {
  templates: any[];
  initialPersona?: any | null;
  compact?: boolean;
  onSave: (profile: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
}

const CAPABILITY_OPTIONS = [
  { id: 'fs_read', label: 'Read files' },
  { id: 'fs_write', label: 'Edit files' },
  { id: 'shell', label: 'Run commands' },
  { id: 'run_verifier', label: 'Run verifiers' },
  { id: 'net_http', label: 'Network / HTTP' },
] as const;

function normalizeCapabilities(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) return ['fs_read'];
  const mapped = raw
    .map((c) => String(c || '').trim())
    .filter(Boolean)
    .map((c) => (c === 'shell_exec' ? 'shell' : c === 'network' ? 'net_http' : c));
  return Array.from(new Set(mapped));
}

export function defaultCapabilitiesForTemplate(tpl: any): string[] {
  if (Array.isArray(tpl?.allowed_capabilities) && tpl.allowed_capabilities.length > 0) {
    return normalizeCapabilities(tpl.allowed_capabilities);
  }
  if (tpl?.role_tier === 'boss') return ['fs_read', 'delegate_to_bot', 'run_verifier'];
  const tid = String(tpl?.id || '');
  if (tid === 'bug-hunter') return ['fs_read', 'fs_write', 'shell', 'run_verifier'];
  if (tid === 'pr-guardian' || tid === 'ci-watch' || tid === 'incident-commander') return ['fs_read', 'shell', 'run_verifier'];
  if (tid === 'paper-analyst') return ['fs_read', 'net_http'];
  const wb = String(tpl?.workbench || '').toLowerCase();
  if (wb === 'coding' || wb === 'engineering') return ['fs_read', 'fs_write', 'shell', 'run_verifier'];
  if (wb === 'quant' || wb === 'research') return ['fs_read', 'run_verifier'];
  return ['fs_read'];
}

export function BotEditor({ templates, initialPersona, compact = false, onSave, onCancel }: BotEditorProps) {
  const { installedWorkbenches, connectedAccounts } = useAppContext();
  const activeWorkbenches = useMemo(
    () => getActiveContributions(installedWorkbenches),
    [installedWorkbenches],
  );
  const activeWorkbenchIds = useMemo(
    () => activeWorkbenches.map((c) => c.canonicalId),
    [activeWorkbenches],
  );
  const visibleTemplates = useMemo(
    () =>
      templates.filter(
        (tpl) =>
          tpl.role_tier === 'boss' ||
          activeWorkbenchIds.includes(canonicalWorkbenchId(tpl.workbench || 'assistant')),
      ),
    [templates, activeWorkbenchIds],
  );
  const defaultWb = activeWorkbenchIds[0] ?? 'assistant';

  const [id, setId] = useState<string>(initialPersona?.id ?? '');
  const [name, setName] = useState<string>(initialPersona?.name ?? '');
  const [role, setRole] = useState<string>(initialPersona?.role ?? '');
  const [workbench, setWorkbench] = useState<string>(initialPersona?.default_workbench ?? defaultWb);
  const [instructions, setInstructions] = useState<string>(initialPersona?.sovereign_instructions ?? '');
  const [maxRisk, setMaxRisk] = useState<string>(initialPersona?.acts_for?.max_autonomous_risk ?? 'low');
  const [capabilities, setCapabilities] = useState<string[]>(
    normalizeCapabilities(initialPersona?.acts_for?.allowed_capabilities),
  );
  const [preferredModelRoute, setPreferredModelRoute] = useState<string>(() => {
    const pm = initialPersona?.preferred_model;
    const pa = initialPersona?.preferred_account_id;
    if (!pm) return '';
    return pa ? `${pa}::${pm}` : `::${pm}`;
  });
  const [allowMobile, setAllowMobile] = useState<boolean>(initialPersona?.acts_for?.allow_mobile_dispatch ?? true);
  const [requireBiometric, setRequireBiometric] = useState<boolean>(
    initialPersona?.acts_for?.require_biometric_for_mutations ?? true,
  );
  const [roleTier, setRoleTier] = useState<string>(initialPersona?.role_tier ?? 'specialist');
  const [autonomyLevel, setAutonomyLevel] = useState<string>(initialPersona?.autonomy_level ?? 'l4_approver');
  const [enabled, setEnabled] = useState<boolean>(initialPersona?.enabled ?? true);
  const initialAvatar = getBotAvatarConfig(initialPersona?.id || 'new-bot', initialPersona?.avatar);
  const [mascot, setMascot] = useState<string>(initialAvatar.mascot);
  const [avatarColor, setAvatarColor] = useState<string>(initialAvatar.color);
  const [outfit, setOutfit] = useState<string | null>(initialAvatar.outfit ?? null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [localGgufModels, setLocalGgufModels] = useState<LocalModelDescriptor[]>([]);

  useEffect(() => {
    let mounted = true;
    daemonClient
      .listLocalModels()
      .then((res) => {
        if (mounted) setLocalGgufModels(res?.models || []);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const modelChoices = useMemo(() => {
    const items: Array<{ key: string; accountId: string; modelId: string; label: string }> = [];
    for (const acc of connectedAccounts) {
      if (acc.status !== 'active') continue;
      const acctLabel = acc.accountName || acc.providerId;
      const catalog = Array.isArray(acc.catalogModels) && acc.catalogModels.length > 0
        ? acc.catalogModels.map((m) => ({ id: m.id, label: m.label || m.id }))
        : (acc.supportedModels ?? []).map((id) => ({ id, label: id }));
      for (const m of catalog) {
        items.push({
          key: `${acc.id}::${m.id}`,
          accountId: acc.id,
          modelId: m.id,
          label: `${acctLabel} · ${m.label}`,
        });
      }
    }
    for (const gguf of localGgufModels) {
      const nativeId = `native:${gguf.file_path}`;
      const sizeGb = (gguf.file_size_bytes / (1024 * 1024 * 1024)).toFixed(1);
      items.push({
        key: `::${nativeId}`,
        accountId: '',
        modelId: nativeId,
        label: `Local GGUF · ${gguf.model_name || gguf.file_name} (${sizeGb} GB)`,
      });
    }
    return items;
  }, [connectedAccounts, localGgufModels]);

  const applyTemplate = (tpl: any) => {
    setId(tpl.id);
    setName(tpl.name);
    setRole(tpl.role);
    setRoleTier(tpl.role_tier ?? 'specialist');
    setAutonomyLevel(tpl.autonomy_level ?? 'l4_approver');
    setWorkbench(tpl.workbench ?? 'coding');
    setInstructions(tpl.sovereign_instructions ?? '');
    if (tpl.max_autonomous_risk) setMaxRisk(tpl.max_autonomous_risk);
    setCapabilities(defaultCapabilitiesForTemplate(tpl));
    if (tpl.preferred_model) {
      setPreferredModelRoute(tpl.preferred_account_id ? `${tpl.preferred_account_id}::${tpl.preferred_model}` : `::${tpl.preferred_model}`);
    } else {
      setPreferredModelRoute('');
    }
    if (typeof tpl.require_biometric_for_mutations === 'boolean') {
      setRequireBiometric(tpl.require_biometric_for_mutations);
    }
    const presetAvatar = getBotAvatarConfig(tpl.id, tpl.avatar);
    setMascot(presetAvatar.mascot);
    setAvatarColor(presetAvatar.color);
    setOutfit(presetAvatar.outfit ?? null);
    setSaveError(null);
  };

  const toggleCapability = (cap: string) => {
    setCapabilities((prev) => (prev.includes(cap) ? prev.filter((c) => c !== cap) : [...prev, cap]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = id.trim();
    if (!cleanId || !name.trim()) return;
    if (!/^[a-zA-Z0-9_-]+$/.test(cleanId)) {
      setSaveError('Bot ID may only contain letters, numbers, hyphens (-), and underscores (_).');
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const avatarSpec = { mascot, color: avatarColor, outfit: outfit || null };
      const isBoss = roleTier === 'boss';
      let preferredModel: string | null = null;
      let preferredAccountId: string | null = null;
      if (preferredModelRoute) {
        const sep = preferredModelRoute.indexOf('::');
        if (sep >= 0) {
          const acc = preferredModelRoute.slice(0, sep);
          preferredAccountId = acc && !acc.startsWith('ai-local') ? acc : null;
          preferredModel = preferredModelRoute.slice(sep + 2) || null;
        } else {
          preferredModel = preferredModelRoute;
        }
      }
      await onSave({
        id: cleanId,
        name: name.trim(),
        role: role.trim() || (isBoss ? 'Chief of Staff' : 'Specialist Bot'),
        role_tier: roleTier,
        autonomy_level: autonomyLevel,
        avatar: avatarSpec,
        default_topology: initialPersona?.default_topology ?? 't1_single_worker',
        default_workbench: workbench,
        preferred_model: preferredModel,
        preferred_account_id: preferredAccountId,
        preferred_effort: initialPersona?.preferred_effort ?? null,
        memory_scope: initialPersona?.memory_scope || `persona:${cleanId}`,
        allowed_triggers: initialPersona?.allowed_triggers || { type: 'owner_only' },
        acts_for: {
          ...(initialPersona?.acts_for ?? {}),
          allowed_workbenches: isBoss ? activeWorkbenchIds : [workbench],
          allowed_capabilities: capabilities.length > 0 ? capabilities : ['fs_read'],
          max_autonomous_risk: maxRisk,
          require_biometric_for_mutations: requireBiometric,
          allow_mobile_dispatch: allowMobile,
        },
        sovereign_instructions: instructions,
        look_around_job_id: initialPersona?.look_around_job_id ?? null,
        max_up_next_items: initialPersona?.max_up_next_items ?? 5,
        enabled,
      });
      saveBotAvatarConfig(cleanId, avatarSpec);
    } catch (err) {
      setSaveError(String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={compact ? 'p-3 text-fg-editor' : 'p-5 overflow-y-auto h-full text-fg-editor'}
      style={{
        backgroundImage: `linear-gradient(to bottom, color-mix(in srgb, ${avatarColor} 9%, transparent) 0%, transparent 130px)`,
      }}
    >
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2.5">
          <BotAvatar botId={id || 'new-bot'} size={32} isBoss={roleTier === 'boss'} config={{ mascot, color: avatarColor, outfit }} />
          <h2 className="text-xs font-semibold">
            {initialPersona ? `${initialPersona.name} · Settings` : roleTier === 'boss' ? 'Configure Boss' : 'Create Bot'}
          </h2>
        </div>
        {!compact && (
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close bot settings"
            className="inline-flex size-6 items-center justify-center rounded text-fg-muted hover:text-fg-editor hover:bg-surface-2 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {saveError && (
        <div role="alert" className="mb-3 px-3 py-2 rounded border border-task-failed/40 bg-task-failed/10 text-xs text-task-failed">
          {saveError}
        </div>
      )}

      {!initialPersona && !compact && visibleTemplates.length > 0 && (
        <div className="mb-4">
          <div className="text-[11px] font-medium text-fg-muted mb-2 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-task-blocked" />
            Starter Templates
          </div>
          <div className="grid grid-cols-2 gap-2">
            {visibleTemplates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => applyTemplate(tpl)}
                className={`flex items-start gap-2 text-left p-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                  id === tpl.id
                    ? 'border-task-active bg-surface-2'
                    : 'border-border-subtle bg-surface-1 hover:bg-surface-2'
                }`}
              >
                <BotAvatar botId={tpl.id} size={24} />
                <div className="min-w-0">
                  <div className="font-medium text-fg-editor truncate">{tpl.name}</div>
                  <div className="text-[10px] text-fg-muted line-clamp-2 mt-0.5">{tpl.description}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3 max-w-xl">
        {/* Avatar customization folded by default so creating a Bot takes 5 seconds */}
        <CollapsibleSection
          title="Customize avatar"
          defaultOpen={false}
          className="rounded-lg border border-border-subtle bg-surface-1/70"
          bodyClassName="px-2.5 pb-2.5 space-y-2"
        >
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {BOT_MASCOT_IDS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMascot(m)}
                className={`rounded-md p-0.5 cursor-pointer transition ${
                  mascot === m ? 'ring-2 ring-workbench-accent' : 'opacity-70 hover:opacity-100'
                }`}
              >
                <BotAvatar botId={id || m} size={26} config={{ mascot: m, color: avatarColor }} />
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {BOT_AVATAR_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => setAvatarColor(hex)}
                aria-label={`Select color ${hex}`}
                className={`size-4 rounded-full border border-border-default cursor-pointer ${
                  avatarColor === hex ? 'ring-2 ring-workbench-accent ring-offset-1 ring-offset-surface-1' : ''
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
          <div className="pt-1">
            <div className="text-[10px] font-semibold text-fg-muted mb-1">Outfit</div>
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setOutfit(null)}
                className={`rounded-md px-2 py-1 text-[10px] border cursor-pointer transition shrink-0 ${
                  !outfit ? 'border-workbench-accent bg-surface-2 text-fg-editor' : 'border-border-subtle text-fg-muted hover:text-fg-editor'
                }`}
              >
                None
              </button>
              {BOT_OUTFITS.map((o) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => setOutfit(o)}
                  title={o}
                  className={`rounded-md p-0.5 cursor-pointer transition shrink-0 ${
                    outfit === o ? 'ring-2 ring-workbench-accent' : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  <BotAvatar botId={id || mascot} size={26} config={{ mascot, color: avatarColor, outfit: o }} />
                </button>
              ))}
            </div>
          </div>
        </CollapsibleSection>

        <div className={`grid ${compact ? 'grid-cols-1' : 'grid-cols-2'} gap-2.5`}>
          <div className="block text-xs">
            <span className="text-fg-muted">Role Tier</span>
            <div className="mt-1 px-2.5 py-1.5 rounded bg-surface-2/60 border border-border-subtle text-fg-muted text-xs">
              {roleTier === 'boss'
                ? `Boss (${activeWorkbenches.length} Active Workbench${activeWorkbenches.length === 1 ? '' : 'es'})`
                : 'Specialist Bot'}
            </div>
          </div>
          <label className="block text-xs">
            <span className="text-fg-muted">Autonomy</span>
            <select
              value={autonomyLevel}
              onChange={(e) => setAutonomyLevel(e.target.value)}
              className="mt-1 w-full px-2.5 py-1.5 rounded bg-surface-2 border border-border-subtle text-fg-editor text-xs"
            >
              <option value="l4_approver">Ask before changes (Default)</option>
              <option value="l3_consultant">Suggest only (Read-only)</option>
              <option value="l2_collaborator">Auto-run safe tasks</option>
            </select>
          </label>
        </div>

        <div className={`grid ${compact ? 'grid-cols-1' : 'grid-cols-2'} gap-2.5`}>
          <label className="block text-xs">
            <span className="text-fg-muted">Bot ID</span>
            <input
              value={id}
              onChange={(e) => setId(e.target.value)}
              disabled={Boolean(initialPersona)}
              placeholder="pr-guardian"
              className="mt-1 w-full px-2.5 py-1.5 rounded bg-surface-2 border border-border-subtle text-fg-editor text-xs disabled:opacity-60"
              required
            />
          </label>
          <label className="block text-xs">
            <span className="text-fg-muted">Display Name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="PR & Diff Guardian"
              className="mt-1 w-full px-2.5 py-1.5 rounded bg-surface-2 border border-border-subtle text-fg-editor text-xs"
              required
            />
          </label>
        </div>

        <div className={`grid ${compact ? 'grid-cols-1' : 'grid-cols-2'} gap-2.5`}>
          <label className="block text-xs">
            <span className="text-fg-muted">Role</span>
            <input
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="Code Reviewer"
              className="mt-1 w-full px-2.5 py-1.5 rounded bg-surface-2 border border-border-subtle text-fg-editor text-xs"
            />
          </label>
          <label className="block text-xs">
            <span className="text-fg-muted">Workbench</span>
            <select
              value={workbench}
              onChange={(e) => setWorkbench(e.target.value)}
              className="mt-1 w-full px-2.5 py-1.5 rounded bg-canvas-inset border border-border-subtle text-fg-editor text-xs"
            >
              {activeWorkbenches.map((wb) => (
                <option key={wb.canonicalId} value={wb.canonicalId}>
                  {wb.label}
                </option>
              ))}
              {!activeWorkbenchIds.includes(canonicalWorkbenchId(workbench)) && (
                <option value={workbench}>{workbench} (not installed)</option>
              )}
            </select>
          </label>
        </div>

        <div className={`grid ${compact ? 'grid-cols-1' : 'grid-cols-2'} gap-2.5`}>
          <label className="block text-xs">
            <span className="text-fg-muted">Preferred Model</span>
            <select
              value={preferredModelRoute}
              onChange={(e) => setPreferredModelRoute(e.target.value)}
              className="mt-1 w-full px-2.5 py-1.5 rounded bg-canvas-inset border border-border-subtle text-fg-editor text-xs"
            >
              <option value="">Follow active model (Default)</option>
              {modelChoices.map((mc) => (
                <option key={mc.key} value={mc.key}>
                  {mc.label}
                </option>
              ))}
              {preferredModelRoute && !modelChoices.some((mc) => mc.key === preferredModelRoute) && (
                <option value={preferredModelRoute}>
                  {preferredModelRoute.split('::').pop()} (pinned)
                </option>
              )}
            </select>
          </label>
          <label className="block text-xs">
            <span className="text-fg-muted">Max Autonomous Risk</span>
            <select
              value={maxRisk}
              onChange={(e) => setMaxRisk(e.target.value)}
              className="mt-1 w-full px-2.5 py-1.5 rounded bg-canvas-inset border border-border-subtle text-fg-editor text-xs"
            >
              <option value="low">Low (Safe Read-Only)</option>
              <option value="medium">Medium (Scoped Edits)</option>
              <option value="high">High (Requires Approval)</option>
            </select>
          </label>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs text-fg-muted">Allowed Capabilities</div>
          <div className="flex flex-wrap gap-1.5">
            {CAPABILITY_OPTIONS.map((cap) => {
              const active = capabilities.includes(cap.id);
              return (
                <button
                  key={cap.id}
                  type="button"
                  onClick={() => toggleCapability(cap.id)}
                  className={`px-2 py-1 rounded border text-[11px] cursor-pointer transition ${
                    active
                      ? 'border-workbench-accent bg-workbench-accent/15 text-fg-editor'
                      : 'border-border-subtle bg-surface-1 text-fg-muted hover:bg-surface-2'
                  }`}
                >
                  {cap.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1">
          <label className="flex items-center gap-2 text-xs text-fg-editor cursor-pointer">
            <input type="checkbox" checked={requireBiometric} onChange={(e) => setRequireBiometric(e.target.checked)} />
            <span>Require Approval for Mutations</span>
          </label>
          <label className="flex items-center gap-2 text-xs text-fg-editor cursor-pointer">
            <input type="checkbox" checked={allowMobile} onChange={(e) => setAllowMobile(e.target.checked)} />
            <span>Allow Mobile Dispatch</span>
          </label>
          <label className="flex items-center gap-2 text-xs text-fg-editor cursor-pointer">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            <span>Enabled</span>
          </label>
        </div>

        <label className="block text-xs">
          <span className="text-fg-muted">Instructions &amp; Behavior</span>
          <textarea
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            rows={4}
            placeholder="Always run cargo test before approving…"
            className="mt-1 w-full px-2.5 py-1.5 rounded bg-surface-2 border border-border-subtle text-fg-editor text-xs font-mono"
          />
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded border border-border-subtle text-xs text-fg-editor hover:bg-surface-2 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-task-active hover:opacity-90 text-on-accent text-xs font-medium disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving…' : 'Save Bot'}
          </button>
        </div>
      </form>
    </div>
  );
}

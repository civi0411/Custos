import React, { useEffect, useState } from 'react';
import { Plus, RefreshCw, Search, X } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { WorkbenchPane, WorkbenchEmptyState, WorkbenchError } from '@/components/common/WorkbenchPane';
import { ArtifactAgentBar } from '@/components/common/ArtifactAgentBar';
import { HumanAgentGuide, useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';
import type { ResearchExecutionRecord, ResearchRecipe } from '@/types/research';

export interface ResearchMethodsPaneProps {
  toolbarNavigation?: React.ReactNode;
  toolbarExtra?: React.ReactNode;
  onShowToast?: (msg: string) => void;
  onAskAgent?: (draft: string) => void;
}

export function ResearchMethodsPane({
  toolbarNavigation,
  toolbarExtra,
  onShowToast,
  onAskAgent,
}: ResearchMethodsPaneProps) {
  const [recipes, setRecipes] = useState<ResearchRecipe[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [executions, setExecutions] = useState<ResearchExecutionRecord[]>([]);
  const [recipesError, setRecipesError] = useState<string | null>(null);
  const [executionsError, setExecutionsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [executionsLoading, setExecutionsLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');

  // Create Method Modal state
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [command, setCommand] = useState('');
  const [description, setDescription] = useState('');
  const [pythonVersion, setPythonVersion] = useState('3.11');

  useAgentSurfaceSync(() => setAttempt((v) => v + 1));

  useEffect(() => {
    let active = true;
    setLoading(true);
    setRecipesError(null);
    daemonClient
      .listResearchRecipes()
      .then((records) => {
        if (!active) return;
        setRecipes(records);
        setSelectedId((previous) =>
          records.some((record) => record.id === previous) ? previous : records[0]?.id || ''
        );
      })
      .catch((reason) => {
        if (active) setRecipesError(String(reason));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  useEffect(() => {
    let active = true;
    setExecutions([]);
    setExecutionsError(null);
    if (!selectedId) {
      setExecutionsLoading(false);
      return;
    }
    setExecutionsLoading(true);
    daemonClient
      .listResearchExecutions(selectedId)
      .then((records) => {
        if (active) setExecutions(records);
      })
      .catch((reason) => {
        if (active) setExecutionsError(String(reason));
      })
      .finally(() => {
        if (active) setExecutionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedId, attempt]);

  const handleSaveRecipe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !command.trim() || saving) return;
    setSaving(true);
    try {
      const id = crypto.randomUUID();
      const recipe: ResearchRecipe = {
        id,
        name: name.trim(),
        description: description.trim() || undefined,
        command: command.trim(),
        environmentSpec: {
          pythonVersion: pythonVersion.trim() || '3.11',
          requirements: [],
        },
        inputs: [],
        outputs: [],
        createdAt: new Date().toISOString(),
      };
      await daemonClient.saveResearchRecipe(recipe);
      onShowToast?.('Saved reproducible method recipe.');
      setAdding(false);
      setName('');
      setCommand('');
      setDescription('');
      setAttempt((v) => v + 1);
      setSelectedId(id);
    } catch (err) {
      onShowToast?.(`Failed to save method: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const selected = recipes.find((recipe) => recipe.id === selectedId);
  const filtered = recipes.filter((recipe) =>
    (recipe.name + ' ' + (recipe.description || '')).toLowerCase().includes(query.toLowerCase())
  );

  return (
    <WorkbenchPane
      toolbar={
        <>
          {toolbarNavigation}
          <span className="wb-meta">{recipes.length} recorded methods</span>
          <span className="wb-toolbar-spacer" />
          {toolbarExtra}
          <button
            type="button"
            className="wb-icon-button"
            aria-label="Refresh research methods"
            title="Refresh"
            disabled={loading}
            onClick={() => setAttempt((value) => value + 1)}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            className="canvas-open-button"
            onClick={() => setAdding(true)}
          >
            <Plus size={12} />
            <span>Record method</span>
          </button>
        </>
      }
    >
      <WorkbenchError message={recipes.length ? recipesError : null} onRetry={() => setAttempt((value) => value + 1)} />
      {adding && (
        <form onSubmit={handleSaveRecipe} className="border-b border-border-subtle bg-surface-1 p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-fg-editor">Record Reproducible Method Recipe</span>
            <button type="button" onClick={() => setAdding(false)} className="wb-icon-button" aria-label="Close record method form" title="Close">
              <X size={14} />
            </button>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              required
              aria-label="Method name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Method name (e.g. Baseline Eval)"
              className="flex-1 min-w-0 rounded border border-border-default bg-canvas px-2.5 py-1 text-xs text-fg-editor outline-none"
            />
            <input
              aria-label="Python version"
              value={pythonVersion}
              onChange={(e) => setPythonVersion(e.target.value)}
              placeholder="Python version (e.g. 3.11)"
              className="w-full sm:w-40 rounded border border-border-default bg-canvas px-2.5 py-1 font-mono text-xs text-fg-editor outline-none"
            />
          </div>
          <input
            required
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            placeholder="Exact shell/python command (e.g. uv run python eval.py --seed 42)"
            className="w-full rounded border border-border-default bg-canvas px-2.5 py-1 font-mono text-xs text-fg-editor outline-none"
          />
          <div className="flex items-center justify-between gap-2">
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short summary / invariants (optional)"
              className="flex-1 rounded border border-border-default bg-canvas px-2.5 py-1 text-xs text-fg-editor outline-none"
            />
            <button type="submit" disabled={saving || !name.trim() || !command.trim()} className="canvas-open-button shrink-0">
              {saving ? 'Saving…' : 'Save Method'}
            </button>
          </div>
        </form>
      )}

      {!loading && !recipesError && recipes.length === 0 ? (
        <HumanAgentGuide
          stage="Research · Reproducible Methods"
          title="Reproduction Method Recipes"
          summary="Stores exact CLI commands, Python/hardware environment specs, and observed execution histories so experiments can be attached to Synthesis handoffs."
          humanRole="Click 'Record method' above to save an exact command & environment spec, then attach it in Synthesis & Handoff."
          agentRole="The Research Agent saves reproducible recipes here automatically when formalizing notebook scripts or benchmark commands."
          askAgentLabel="Ask Agent to Extract Method"
          askAgentPrompt="Extract a reproducible method recipe (exact command, Python environment, inputs, and expected outputs) from our current study."
          onAskAgent={onAskAgent}
          primaryAction={
            <button type="button" onClick={() => setAdding(true)} className="canvas-open-button">
              <Plus size={12} />
              <span>Record Method</span>
            </button>
          }
        />
      ) : (
        <div className="wb-split flex flex-1 min-h-0">
          <aside className="wb-master flex flex-col min-h-0 border-r border-border-subtle">
            <label className="wb-search">
              <Search size={13} aria-hidden="true" />
              <input
                aria-label="Find a research method"
                placeholder="Find a method…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <div className="flex-1 overflow-auto">
              {loading && !recipes.length ? (
                <WorkbenchEmptyState title="Loading methods…" busy />
              ) : (
                filtered.map((recipe) => (
                  <div key={recipe.id} className={'wb-source-row ' + (recipe.id === selectedId ? 'is-selected' : '')}>
                    <button
                      type="button"
                      aria-current={recipe.id === selectedId ? 'true' : undefined}
                      onClick={() => setSelectedId(recipe.id)}
                    >
                      <span>{recipe.name}</span>
                      {recipe.description && <small className="line-clamp-2">{recipe.description}</small>}
                    </button>
                  </div>
                ))
              )}
              {!loading && !recipesError && !filtered.length && <WorkbenchEmptyState title="No matching methods" />}
            </div>
          </aside>
          <main className="min-h-0 min-w-0 flex-1 overflow-auto">
            {recipesError && !recipes.length ? (
              <WorkbenchEmptyState
                title="Methods could not be loaded"
                description={recipesError}
                action={
                  <button type="button" className="canvas-open-button" onClick={() => setAttempt((value) => value + 1)}>
                    Retry
                  </button>
                }
              />
            ) : selected ? (
              <article className="wb-document select-text">
                <h1>{selected.name}</h1>
                {selected.description && <p className="wb-document-byline">{selected.description}</p>}
                <ArtifactAgentBar
                  title="Method Reproducibility"
                  sourceTabId="knowledge"
                  className="my-3"
                  onAskAgent={onAskAgent}
                  onShowToast={onShowToast}
                  jobActions={[
                    {
                      jobId: 'research__reproduce',
                      label: 'Reproduce Run',
                      lens: 'research',
                      getInputs: () => ({
                        code_repo: 'workspace',
                        config_yaml: selected.command,
                        seeds: [42],
                      }),
                    },
                  ]}
                  steerActions={[
                    {
                      id: `audit-recipe-${selected.id}`,
                      label: 'Audit Recipe',
                      prompt: `Audit reproducible method recipe "${selected.name}" (${selected.id}) for missing seeds, environment pins, or data leakage:\n\`\`\`\n${selected.command}\n\`\`\``,
                    },
                    {
                      id: `to-notebook-${selected.id}`,
                      label: 'Materialize in Notebook',
                      prompt: `Convert method recipe "${selected.name}" into executable Python cells on the Research Notebook using \`notebook_upsert_cell\`:\n\`\`\`\n${selected.command}\n\`\`\``,
                    },
                  ]}
                />
                <section>
                  <h2>Command</h2>
                  <pre className="wb-code-block">{selected.command}</pre>
                  <p className="wb-meta">Recorded recipe · opening this view does not execute it.</p>
                </section>
                <section>
                  <h2>Environment</h2>
                  <dl className="wb-property-list">
                    <dt>Python</dt>
                    <dd>{selected.environmentSpec.pythonVersion || 'Not recorded'}</dd>
                    <dt>Hardware</dt>
                    <dd>{selected.environmentSpec.hardware || 'Not recorded'}</dd>
                    <dt>Container</dt>
                    <dd>{selected.environmentSpec.containerImage || 'Not specified'}</dd>
                    <dt>Requirements</dt>
                    <dd>
                      {selected.environmentSpec.requirements.length ? (
                        <pre className="whitespace-pre-wrap">{selected.environmentSpec.requirements.join('\n')}</pre>
                      ) : (
                        'Not recorded'
                      )}
                    </dd>
                    <dt>Inputs</dt>
                    <dd>{selected.inputs.length} versioned references</dd>
                    <dt>Outputs</dt>
                    <dd>{selected.outputs.length} expected paths</dd>
                  </dl>
                </section>
                <section>
                  <h2>Observed executions</h2>
                  {executionsError && (
                    <WorkbenchError message={executionsError} onRetry={() => setAttempt((value) => value + 1)} />
                  )}
                  {executionsLoading ? (
                    <p role="status" className="wb-meta">Loading executions…</p>
                  ) : !executionsError && !executions.length ? (
                    <p className="wb-meta">No execution records for this method.</p>
                  ) : (
                    executions.map((record) => (
                      <details className="wb-disclosure" key={record.id}>
                        <summary>
                          <span>{record.startedAt}</span>
                          <span className="ml-3">{record.status}</span>
                          {record.exitCode != null && <span className="ml-3">exit {record.exitCode}</span>}
                        </summary>
                        <dl className="wb-property-list">
                          <dt>Execution</dt>
                          <dd className="font-mono">{record.id}</dd>
                          <dt>Artifacts</dt>
                          <dd>{record.artifacts.length} recorded references</dd>
                          <dt>Output log</dt>
                          <dd>{record.stdoutCasUri || 'Not recorded'}</dd>
                        </dl>
                      </details>
                    ))
                  )}
                </section>
              </article>
            ) : null}
          </main>
        </div>
      )}
    </WorkbenchPane>
  );
}

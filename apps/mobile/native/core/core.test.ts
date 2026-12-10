import { describe, expect, it } from 'vitest';
import {
  CommandIdPolicy,
  CUSTOS_DARK_PALETTE,
  CUSTOS_LIGHT_PALETTE,
  CUSTOS_MASCOT_IDS,
  CustosDirectRpcTransport,
  DurableDraftStore,
  groupWorkspacesByRepo,
  mapRawPersonaItem,
  MobileCoreContainer,
  PairingService,
  parseGitHubTarget,
  resolveMobileBotAvatar,
  UniversalVaultAdapter,
  type ConnectionState,
  type DaemonEvent,
  type DaemonTransportPort,
} from './index';

class FakeTransport implements DaemonTransportPort {
  public endpoint = '';
  public token = '';
  public calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  private handlers = new Map<string, (params: Record<string, unknown>) => unknown>();

  on(method: string, fn: (params: Record<string, unknown>) => unknown) {
    this.handlers.set(method, fn);
  }
  configure(endpoint: string, deviceToken: string) {
    this.endpoint = endpoint;
    this.token = deviceToken;
  }
  getEndpoint() {
    return this.endpoint;
  }
  getDeviceToken() {
    return this.token;
  }
  getState() {
    return this.endpoint ? ('connected' as const) : ('disconnected' as const);
  }
  onStateChange() {
    return () => {};
  }
  subscribeGlobal(_l: (e: DaemonEvent) => void) {
    return () => {};
  }
  async call<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const stamped = CommandIdPolicy.ensureCommandId(method, params);
    this.calls.push({ method, params: stamped });
    const h = this.handlers.get(method);
    return (h ? await h(stamped) : []) as T;
  }
}

describe('Custos Mobile 2.0 OOP Core', () => {
  it('matches Desktop Warm Obsidian and Warm Paper palette tokens 1:1', () => {
    expect(CUSTOS_DARK_PALETTE.bgCanvas).toBe('#171716');
    expect(CUSTOS_DARK_PALETTE.accent).toBe('#47d7a8');
    expect(CUSTOS_LIGHT_PALETTE.bgCanvas).toBe('#faf9f6');
    expect(CUSTOS_LIGHT_PALETTE.accent).toBe('#0f766e');
  });

  it('uses 16 original Custos mascots and migrates legacy IDs cleanly', () => {
    expect(CUSTOS_MASCOT_IDS.length).toBe(16);
    expect(resolveMobileBotAvatar('boss').mascot).toBe('snowy-owl');
    expect(resolveMobileBotAvatar('boss').outfit).toBe('tie');
    expect(resolveMobileBotAvatar('bot-x', { mascot: 'A1', color: '#1f2126' }).mascot).toBe(
      'snowy-owl',
    );
    expect(resolveMobileBotAvatar('bot-y', { mascot: 'J1', color: '#f4c4cf' }).mascot).toBe(
      'red-fox',
    );
  });

  it('syncs CommandIdPolicy with daemon classify_method for read vs mutating RPCs', () => {
    // Read-only methods must NOT receive command_id
    expect(CommandIdPolicy.requiresCommandId('v1.terminal.write')).toBe(false);
    expect(CommandIdPolicy.requiresCommandId('v1.terminal.resize')).toBe(false);
    expect(CommandIdPolicy.requiresCommandId('v1.workflow.session_runs')).toBe(false);
    expect(CommandIdPolicy.requiresCommandId('v1.workflow.runs')).toBe(false);
    expect(CommandIdPolicy.requiresCommandId('v1.settings.get')).toBe(false);
    expect(CommandIdPolicy.requiresCommandId('v1.health')).toBe(false);
    expect(CommandIdPolicy.requiresCommandId('v1.workspaces.list')).toBe(false);

    // Mutating suffixes MUST receive command_id
    expect(CommandIdPolicy.requiresCommandId('v1.settings.set')).toBe(true);
    expect(CommandIdPolicy.requiresCommandId('v1.github.activate_defaults')).toBe(true);
    expect(CommandIdPolicy.requiresCommandId('v1.workspace.git.fetch')).toBe(true);
    expect(CommandIdPolicy.requiresCommandId('v1.workspace.git.pull')).toBe(true);
    expect(CommandIdPolicy.requiresCommandId('v1.workspace.git.push')).toBe(true);
    expect(CommandIdPolicy.requiresCommandId('v1.tasks.complete')).toBe(true);
    expect(CommandIdPolicy.requiresCommandId('v1.tasks.advance')).toBe(true);
    expect(CommandIdPolicy.requiresCommandId('v1.workspace.git.commit')).toBe(true);
    expect(CommandIdPolicy.requiresCommandId('v1.github.repos.clone')).toBe(true);
    expect(CommandIdPolicy.requiresCommandId('v1.github.prs.create')).toBe(true);
    expect(CommandIdPolicy.requiresCommandId('v1.github.runs.list')).toBe(false);
    expect(CommandIdPolicy.requiresCommandId('v1.personas.items.resolve')).toBe(true);
  });

  it('persists durable drafts and safely rolls back failed sends without clobbering new edits', () => {
    const drafts = new DurableDraftStore();
    drafts.saveDebounced('sess_1', {
      text: 'Fix login race condition',
      planFirst: true,
      mentions: [],
    });
    expect(drafts.read('sess_1').text).toBe('Fix login race condition');
    expect(drafts.read('sess_1').planFirst).toBe(true);

    const snapshot = drafts.beginSend('sess_1');
    expect(snapshot.text).toBe('Fix login race condition');
    expect(drafts.read('sess_1').text).toBe('');

    const restored = drafts.rollbackFailedSend('sess_1');
    expect(restored?.text).toBe('Fix login race condition');
    expect(drafts.read('sess_1').text).toBe('Fix login race condition');
  });

  it('parses custos://pair URIs, uses parsed/random 32-byte keys, and rolls back Host A on failed Host B pairing', async () => {
    const uri =
      'custos://pair?host=host_1&pk=abc123def&epoch=2&ticket=tkt_999&lan=http://192.168.1.25:3000';
    const parsed = PairingService.parsePairingUri(uri);
    expect(parsed).toEqual({
      endpoint: 'http://192.168.1.25:3000',
      ticket: 'tkt_999',
      hostId: 'host_1',
      publicKeyHex: 'abc123def',
      epoch: 2,
    });

    const transport = new FakeTransport();
    transport.on('v1.pairing.exchange', (params) => {
      if (params.ticket === 'bad_ticket') {
        throw new Error('Invalid pairing ticket');
      }
      return {
        device_id: 'mob_42',
        device_token: 'tok_secret_a',
        authority_epoch: 2,
      };
    });
    const core = new MobileCoreContainer(new UniversalVaultAdapter(), transport);
    const hostA = await core.pairing.pairWithUri(uri, 'iPhone 16');
    expect(hostA.deviceId).toBe('mob_42');
    expect(hostA.deviceToken).toBe('tok_secret_a');
    expect(transport.getEndpoint()).toBe('http://192.168.1.25:3000');
    expect(transport.getDeviceToken()).toBe('tok_secret_a');
    expect(transport.calls[0].params.public_key_hex).toBe('abc123def');
    expect(typeof transport.calls[0].params.command_id).toBe('string');

    // Mistyping Host B's ticket must restore Host A's endpoint & token
    await expect(
      core.pairing.pairWithTicket({
        endpoint: 'http://192.168.1.99:3000',
        ticket: 'bad_ticket',
        deviceName: 'iPhone 16',
      }),
    ).rejects.toThrow('Invalid pairing ticket');

    expect(transport.getEndpoint()).toBe('http://192.168.1.25:3000');
    expect(transport.getDeviceToken()).toBe('tok_secret_a');
    const activeAfterFail = await core.pairing.getActiveHost();
    expect(activeAfterFail?.id).toBe(hostA.id);

    // Manual ticket pairing without pk generates a 32-byte (64-char) random hex key
    const failedExchangeParams = transport.calls[1].params;
    expect(String(failedExchangeParams.public_key_hex)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('normalizes persona triage decisions for Approve, Skip, and multi-option question answers', async () => {
    const transport = new FakeTransport();
    transport.on('v1.hooks.permission.pending', () => [
      { request_id: 'req_1', tool_name: 'run_command', command_preview: 'cargo test' },
    ]);
    transport.on('v1.personas.items.list', () => [
      {
        id: 'item_1',
        persona_id: 'boss',
        persona_name: 'Boss',
        bucket: 'needs_you',
        title: 'Ship release?',
        question_prompt: 'Ready to tag v0.2?',
        options: ['Yes', 'Hold'],
      },
    ]);
    const core = new MobileCoreContainer(new UniversalVaultAdapter(), transport);
    core.transport.configure('http://127.0.0.1:3000', '');
    const snap = await core.triage.loadSnapshot();
    expect(snap.pendingTotal).toBe(2);

    // 1. Question option label/value maps to decision: 'answer'
    await core.triage.resolvePersonaItem('item_1', 'Yes', ['Yes']);
    let last = transport.calls[transport.calls.length - 1];
    expect(last.method).toBe('v1.personas.items.resolve');
    expect(last.params.decision).toBe('answer');
    expect(last.params.selected_options).toEqual(['Yes']);

    // 2. 'Approve' (capitalized/whitespace) normalizes to 'approve'
    await core.triage.resolvePersonaItem('item_2', '  Approve  ');
    last = transport.calls[transport.calls.length - 1];
    expect(last.params.decision).toBe('approve');
    expect(last.params.selected_options).toBeUndefined();

    // 3. 'Skip' normalizes to daemon-valid 'dismiss'
    await core.triage.resolvePersonaItem('item_3', 'Skip');
    last = transport.calls[transport.calls.length - 1];
    expect(last.params.decision).toBe('dismiss');

    await core.triage.haltDraftQuantTickets('Emergency test');
    last = transport.calls[transport.calls.length - 1];
    expect(last.method).toBe('v1.quant.kill_switch');
    expect(typeof last.params.command_id).toBe('string');
  });

  it('steps tasks cleanly through draft -> queued -> running -> v1.tasks.complete', async () => {
    const transport = new FakeTransport();
    const core = new MobileCoreContainer(new UniversalVaultAdapter(), transport);

    await core.work.completeTask('task_draft_1', 'draft');
    expect(transport.calls.map((c) => ({ m: c.method, target: c.params.target_status }))).toEqual([
      { m: 'v1.tasks.advance', target: 'queued' },
      { m: 'v1.tasks.advance', target: 'running' },
      { m: 'v1.tasks.complete', target: undefined },
    ]);
    expect(transport.calls[2].params.task_id).toBe('task_draft_1');
    expect(transport.calls[2].params.summary).toBe('Completed from Custos Mobile');
    expect(typeof transport.calls[2].params.command_id).toBe('string');

    transport.calls = [];
    await core.work.advanceTaskStatus('task_queued_2', 'completed', 'queued');
    expect(transport.calls.map((c) => ({ m: c.method, target: c.params.target_status }))).toEqual([
      { m: 'v1.tasks.advance', target: 'running' },
      { m: 'v1.tasks.complete', target: undefined },
    ]);
  });

  it('creates new persona topic threads with thread_id="new" and restores connected state on SSE onopen', async () => {
    const transport = new FakeTransport();
    const core = new MobileCoreContainer(new UniversalVaultAdapter(), transport);

    await core.team.askPersona({
      personaId: 'boss',
      threadId: 'new',
      threadTitle: 'Q3 Architecture',
      prompt: 'Start new topic thread: Q3 Architecture',
    });
    expect(transport.calls[0].method).toBe('v1.personas.ask');
    expect(transport.calls[0].params.thread_id).toBe('new');
    expect(transport.calls[0].params.thread_title).toBe('Q3 Architecture');

    // Verify CustosDirectRpcTransport SSE onerror -> connecting, onopen -> connected recovery
    const prevEventSource = globalThis.EventSource;
    class StubEventSource {
      static latest: StubEventSource | null = null;
      public onopen: (() => void) | null = null;
      public onmessage: ((ev: MessageEvent) => void) | null = null;
      public onerror: (() => void) | null = null;
      public closed = false;
      constructor(public readonly url: string) {
        StubEventSource.latest = this;
      }
      addEventListener() {}
      close() {
        this.closed = true;
      }
    }
    (globalThis as unknown as { EventSource: typeof StubEventSource }).EventSource =
      StubEventSource;
    try {
      const rpc = new CustosDirectRpcTransport();
      const observed: ConnectionState[] = [];
      rpc.onStateChange((s) => observed.push(s));
      rpc.configure('http://127.0.0.1:3000', 'tok_live');
      expect(rpc.getState()).toBe('connected');

      const unsub = rpc.subscribeGlobal(() => {});
      expect(StubEventSource.latest?.url).toContain('token=tok_live');

      StubEventSource.latest?.onerror?.();
      expect(rpc.getState()).toBe('connecting');

      StubEventSource.latest?.onopen?.();
      expect(rpc.getState()).toBe('connected');
      expect(observed).toEqual(['connected', 'connecting', 'connected']);

      unsub();
      expect(StubEventSource.latest?.closed).toBe(true);
    } finally {
      (globalThis as unknown as { EventSource: typeof prevEventSource }).EventSource =
        prevEventSource;
    }
  });

  it('loads unified staged + unstaged source control snapshot', async () => {
    const transport = new FakeTransport();
    transport.on('v1.workspace.diff', (p) =>
      p.staged
        ? [{ path: 'src/lib.rs', status: 'M', is_staged: true, additions: 8, deletions: 2 }]
        : [{ path: 'README.md', status: 'M', is_staged: false, additions: 3, deletions: 0 }],
    );
    transport.on('v1.workspace.git.repository', () => ({
      branch: 'feat/mobile-2',
      head: 'a1b2c3d4e5f6',
      history: [{ oid: 'a1b2c3d4e5f6', subject: 'feat: mobile stage', author: 'Dev' }],
    }));
    const core = new MobileCoreContainer(new UniversalVaultAdapter(), transport);
    const git = await core.sourceControl.loadSourceControl('ws_1');
    expect(git.branch).toBe('feat/mobile-2');
    expect(git.staged.length).toBe(1);
    expect(git.unstaged.length).toBe(1);
    expect(git.totalAdditions).toBe(11);
  });

  it('parses http(s) ?pair= and #pair= web pairing links alongside custos://pair URIs', () => {
    const wrapped = `http://192.168.1.25:3001/?pair=${encodeURIComponent(
      'custos://pair?host=host_web&pk=deadbeef&epoch=3&ticket=tkt_wrapped&lan=http://192.168.1.25:3001',
    )}`;
    expect(PairingService.parsePairingUri(wrapped)).toEqual({
      endpoint: 'http://192.168.1.25:3001',
      ticket: 'tkt_wrapped',
      hostId: 'host_web',
      publicKeyHex: 'deadbeef',
      epoch: 3,
    });

    expect(PairingService.parsePairingUri('http://192.168.1.25:3001/#pair=tkt_hash')).toEqual({
      endpoint: 'http://192.168.1.25:3001',
      ticket: 'tkt_hash',
      hostId: undefined,
      publicKeyHex: undefined,
      epoch: undefined,
    });

    expect(PairingService.parsePairingUri('https://10.0.0.8:3001/?ticket=tkt_direct')).toEqual({
      endpoint: 'https://10.0.0.8:3001',
      ticket: 'tkt_direct',
      hostId: undefined,
      publicKeyHex: undefined,
      epoch: undefined,
    });
  });

  it('filters unconfigured cloud models when configured providers exist while preserving local models', async () => {
    const transport = new FakeTransport();
    transport.on('v1.models.catalog', () => ({
      models: [
        { id: 'claude-3-7-sonnet', label: 'Claude 3.7 Sonnet', provider_type: 'anthropic' },
        { id: 'qwen2.5-coder:7b', label: 'Qwen 2.5 Coder 7B', provider_type: 'local' },
        { id: 'gpt-4.1', label: 'GPT-4.1', provider_type: 'openai' },
      ],
    }));
    transport.on('v1.providers.list', () => [
      { id: 'p_ant', service_type: 'anthropic', status: 'unconfigured', api_key_masked: 'none' },
      { id: 'p_oai', service_type: 'openai', status: 'configured', api_key_masked: 'sk-...99' },
    ]);
    const core = new MobileCoreContainer(new UniversalVaultAdapter(), transport);
    const catalog = await core.sessions.listModelCatalog();
    expect(catalog.map((m) => m.id)).toEqual(['gpt-4.1', 'qwen2.5-coder:7b']);
  });

  it('derives informative titles for generic Completed task items and supports batch HITL resolve', async () => {
    const genericHandled = mapRawPersonaItem({
      id: 'it_handled_1',
      persona_id: 'boss',
      bucket: 'handled',
      title: 'Completed task task_deadbeef1234',
      summary: '**Updated the SADE Flow artifact** with clean retry guards. Verified tests.',
    });
    expect(genericHandled.title).toBe('Updated the SADE Flow artifact with clean retry guards');
    expect(genericHandled.body).toContain('Updated the SADE Flow artifact');

    const transport = new FakeTransport();
    const core = new MobileCoreContainer(new UniversalVaultAdapter(), transport);
    await core.triage.batchResolvePersonaItems(['it_1', 'it_2'], 'approve');
    const call = transport.calls[0];
    expect(call.method).toBe('v1.personas.items.batch_resolve');
    expect(call.params.item_ids).toEqual(['it_1', 'it_2']);
    expect(call.params.decision).toBe('approve');
    expect(call.params.resolutions).toEqual([
      { item_id: 'it_1', decision: 'approve' },
      { item_id: 'it_2', decision: 'approve' },
    ]);
    expect(typeof call.params.command_id).toBe('string');
  });

  it('lists 1-level directory trees, searches/writes/discards files, and skips invalid empty quant positions', async () => {
    const transport = new FakeTransport();
    transport.on('v1.workspace.files.tree', () => ({
      entries: [{ name: 'src', path: 'src', is_dir: true }],
    }));
    transport.on('v1.workspace.files.search', () => ({
      matches: [{ path: 'src/App.tsx', line: 12, text: 'export const App' }],
    }));
    const core = new MobileCoreContainer(new UniversalVaultAdapter(), transport);

    const files = await core.sourceControl.listFiles('ws_1');
    expect(files[0].isDir).toBe(true);
    expect(transport.calls[0].params.max_depth).toBe(1);

    const matches = await core.sourceControl.searchFiles('ws_1', 'App');
    expect(matches[0]).toEqual({ path: 'src/App.tsx', line: 12, text: 'export const App' });
    expect(transport.calls[1].params.command_id).toBeUndefined();

    await core.sourceControl.writeFile('ws_1', 'notes.md', '# Hi');
    expect(transport.calls[2].method).toBe('v1.workspace.files.write');
    expect(typeof transport.calls[2].params.command_id).toBe('string');

    await core.sourceControl.discardFile('ws_1', 'notes.md');
    expect(transport.calls[3].method).toBe('v1.workspace.git.discard');
    expect(typeof transport.calls[3].params.command_id).toBe('string');

    transport.calls = [];
    await core.ops.loadOpsAndDomains();
    expect(transport.calls.some((c) => c.method === 'v1.quant.positions.list')).toBe(false);
  });

  it('parses GitHub URLs/slugs, groups worktrees by repo, and invokes clone/PR/CI RPCs', async () => {
    expect(parseGitHubTarget('https://github.com/acme/custos/pull/42')).toEqual({
      owner: 'acme',
      repo: 'custos',
      slug: 'acme/custos',
      kind: 'pr',
      number: 42,
    });
    expect(parseGitHubTarget('acme/custos#19')).toEqual({
      owner: 'acme',
      repo: 'custos',
      slug: 'acme/custos',
      kind: 'issue',
      number: 19,
    });
    expect(parseGitHubTarget('not a repo')).toBeNull();

    const groups = groupWorkspacesByRepo([
      {
        id: 'ws_2',
        name: 'custos-feat',
        projectName: 'custos',
        branch: 'feat/mobile',
        path: '/repo/.wt/feat',
        repoPath: '/repo',
        status: 'active',
        isPrimary: false,
      },
      {
        id: 'ws_1',
        name: 'custos',
        projectName: 'custos',
        branch: 'main',
        path: '/repo',
        repoPath: '/repo',
        githubRepo: 'acme/custos',
        status: 'active',
        isPrimary: true,
      },
    ]);
    expect(groups.length).toBe(1);
    expect(groups[0].workspaces.map((w) => w.id)).toEqual(['ws_1', 'ws_2']);

    const transport = new FakeTransport();
    transport.on('v1.github.repos.clone', () => ({
      ok: true,
      repo: 'acme/custos',
      path: '/Users/mac/Projects/custos',
      workspace: { id: 'ws_new', name: 'custos', path: '/Users/mac/Projects/custos', branch: 'main' },
    }));
    transport.on('v1.github.runs.list', () => ({
      repo: 'acme/custos',
      runs: [{ databaseId: 9, displayTitle: 'CI', workflowName: 'CI', status: 'completed', conclusion: 'success', url: 'https://github.com/acme/custos/actions/runs/9' }],
    }));
    const core = new MobileCoreContainer(new UniversalVaultAdapter(), transport);

    const cloned = await core.setupSettings.cloneGitHubRepo('acme/custos');
    expect(cloned.ok).toBe(true);
    expect(cloned.workspace?.id).toBe('ws_new');
    expect(typeof transport.calls[0].params.command_id).toBe('string');

    const ci = await core.setupSettings.listWorkspaceRuns('ws_new');
    expect(ci.runs.length).toBe(1);
    expect(transport.calls[1].params.command_id).toBeUndefined();
  });

  it('derives Mobile workbench package states from v1.packages.list_inventory', async () => {
    const transport = new FakeTransport();
    transport.on('v1.packages.list_inventory', () => ({
      items: [
        { component_id: 'assistant', state: 'builtin', enabled_in_profile: '1', is_enabled: true },
        { component_id: 'coding', state: 'installed', enabled_in_profile: '1', is_enabled: true },
        { component_id: 'research', state: 'installed', enabled_in_profile: '0', is_enabled: false },
        { component_id: 'quant', state: 'discovered', enabled_in_profile: '0', is_enabled: false },
      ],
    }));
    const core = new MobileCoreContainer(new UniversalVaultAdapter(), transport);
    const states = await core.setupSettings.getWorkbenchStates();
    expect(states).toEqual({
      copilot: 'builtin',
      coding: 'active',
      research: 'disabled',
      quant: 'disabled',
    });
    expect(transport.calls[0].method).toBe('v1.packages.list_inventory');
    expect(transport.calls[0].params.command_id).toBeUndefined();

    transport.on('v1.packages.list_inventory', () => ({
      items: [
        { component_id: 'assistant', state: 'builtin', enabled_in_profile: null },
        { component_id: 'coding', state: 'builtin', enabled_in_profile: '0' },
        { component_id: 'research', state: 'failed', enabled_in_profile: '0' },
        { component_id: 'research', state: 'builtin', enabled_in_profile: '0' },
        { component_id: 'quant', state: 'builtin', enabled_in_profile: null },
      ],
    }));
    const legacy = await core.setupSettings.getWorkbenchStates();
    expect(legacy).toEqual({
      copilot: 'builtin',
      coding: 'disabled',
      research: 'disabled',
      quant: 'active',
    });

    transport.on('v1.packages.list_inventory', () => ({
      items: [{ component_id: 'assistant', state: 'builtin', enabled_in_profile: '1', is_enabled: true }],
    }));
    const minimal = await core.setupSettings.getWorkbenchStates();
    expect(minimal).toEqual({
      copilot: 'builtin',
      coding: 'not_installed',
      research: 'not_installed',
      quant: 'not_installed',
    });

    // Reject HTML 200 SPA fallback when probing /api/health
    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        new Response('<!doctype html><html></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        })) as typeof fetch;
      await expect(core.pairing.connectLocalComputer('http://127.0.0.1:4173')).rejects.toThrow();

      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ status: 'ok' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })) as typeof fetch;
      const connected = await core.pairing.connectLocalComputer('http://127.0.0.1:3000');
      expect(connected.endpoint).toBe('http://127.0.0.1:3000');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

import { describe, expect, it } from 'vitest';
import { MobileCoreContainer } from './application/MobileCoreContainer';
import { CommandIdPolicy, type ConnectionState, type DaemonTransportPort } from './domain/transport/TransportPorts';
import { WebVaultAdapter } from './infrastructure/storage/WebVaultAndKvAdapters';

class MockTransport implements DaemonTransportPort {
  public calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  private state: ConnectionState = 'connected';

  configure(_endpoint: string, _token: string): void {}
  getState(): ConnectionState {
    return this.state;
  }
  onStateChange(_listener: (state: ConnectionState) => void): () => void {
    return () => {};
  }
  subscribeGlobal(): () => void {
    return () => {};
  }
  async call<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const ensured = CommandIdPolicy.ensureCommandId(method, params);
    this.calls.push({ method, params: ensured });
    if (method === 'v1.hooks.permission.pending') {
      return [{ request_id: 'hk-1', tool_name: 'bash', command_preview: 'ls -la' }] as T;
    }
    if (method === 'v1.assistant.outbox.list') {
      return [{ id: 'ob-1', title: 'Send Report', recipient: 'team@custos.dev', payload_summary: 'PR #181', status: 'pending' }] as T;
    }
    if (method === 'v1.memory.proposals.list') {
      return { proposals: [{ proposal_id: 'mp-1', subject: 'repo', predicate: 'uses', object: 'SQLite WAL' }] } as T;
    }
    if (method === 'v1.experiment.list') {
      return { attempts: [{ id: 'exp-1', backend: 'modal', exec_state: 'running' }] } as T;
    }
    if (method === 'v1.quant.strategies.list' || method === 'v1.quant.positions.list') {
      return [] as T;
    }
    return {} as T;
  }
}

describe('Custos Mobile Core (Pure OOP Zero-UI)', () => {
  it('closes Guard E2EE flows: hooks, outbox approve+dispatch, memory {proposals}/{accept}, experiments', async () => {
    const transport = new MockTransport();
    const core = new MobileCoreContainer(new WebVaultAdapter(), transport);

    const snap = await core.guard.loadSnapshot();
    expect(snap.codingHooks[0].requestId).toBe('hk-1');
    expect(snap.outboxItems[0].title).toBe('Send Report');
    expect(snap.memoryProposals[0].proposalId).toBe('mp-1');
    expect(snap.experiments[0].attemptId).toBe('exp-1');

    await core.guard.approveAndDispatchOutbox('ob-1');
    await core.guard.resolveMemoryProposal('mp-1', true);

    const methods = transport.calls.map((c) => c.method);
    expect(methods).toContain('v1.assistant.outbox.approve');
    expect(methods).toContain('v1.assistant.outbox.dispatch');
    const memCall = transport.calls.find((c) => c.method === 'v1.memory.proposals.resolve');
    expect(memCall?.params.accept).toBe(true);
    expect(typeof memCall?.params.command_id).toBe('string');
  });

  it('toggles automation jobs with idempotency command_id', async () => {
    const transport = new MockTransport();
    const core = new MobileCoreContainer(new WebVaultAdapter(), transport);
    await core.automations.toggleJob('job-42', false);
    const call = transport.calls.find((c) => c.method === 'v1.automation.jobs.toggle');
    expect(call?.params.job_id).toBe('job-42');
    expect(call?.params.enabled).toBe(false);
    expect(typeof call?.params.command_id).toBe('string');
  });
});


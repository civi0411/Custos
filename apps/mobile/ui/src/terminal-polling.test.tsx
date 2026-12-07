// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
import {
  MobileCoreContainer,
  UniversalVaultAdapter,
  type DaemonEvent,
  type DaemonTransportPort,
} from '@mobile-core/index';
import { MobileCoreProvider } from './providers/MobileCoreProvider';
import { MobileTerminalPane } from './screens/workspace-stage/MobileTerminalAndFilesDrawer';

class TestPtyTransport implements DaemonTransportPort {
  public readSeqs: number[] = [];
  public inFlight = 0;
  public maxConcurrent = 0;
  private step = 0;

  configure() {}
  getEndpoint() {
    return 'http://127.0.0.1:3000';
  }
  getState() {
    return 'connected' as const;
  }
  onStateChange() {
    return () => {};
  }
  subscribeGlobal(_l: (e: DaemonEvent) => void) {
    return () => {};
  }

  async call<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (method === 'v1.terminal.read') {
      this.inFlight += 1;
      this.maxConcurrent = Math.max(this.maxConcurrent, this.inFlight);
      const fromSeq = Number(params.from_seq ?? 0);
      this.readSeqs.push(fromSeq);
      this.step += 1;
      try {
        if (this.step === 1) {
          // Simulate slow network + ANSI-only escape sequence (strips to empty string)
          await new Promise((r) => setTimeout(r, 700));
          return { data: '\x1b[32m\x1b[0m', next_seq: 48 } as T;
        }
        return { data: 'custos$ ok\n', next_seq: 59 } as T;
      } finally {
        this.inFlight -= 1;
      }
    }
    return {} as T;
  }
}

describe('MobileTerminalPane sequential PTY polling & ANSI cursor progression', () => {
  it('never overlaps slow readTerminal calls and advances seq past ANSI-only chunks', async () => {
    vi.useFakeTimers();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const transport = new TestPtyTransport();
    const core = new MobileCoreContainer(new UniversalVaultAdapter(), transport);

    try {
      await act(async () => {
        root.render(
          <MobileCoreProvider coreInstance={core}>
            <MobileTerminalPane terminalId="pty_1" workspaceName="Custos" />
          </MobileCoreProvider>,
        );
      });

      // Advance 600ms while first 700ms RPC is still in-flight: must NOT fire a 2nd overlapping poll
      await act(async () => {
        await vi.advanceTimersByTimeAsync(600);
      });
      expect(transport.readSeqs).toEqual([0]);
      expect(transport.maxConcurrent).toBe(1);

      // Finish first 700ms ANSI-only RPC + 550ms wait -> 2nd poll MUST request from_seq: 48 (not 0!)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(750);
      });
      expect(transport.maxConcurrent).toBe(1);
      expect(transport.readSeqs.slice(0, 2)).toEqual([0, 48]);
      expect(container.textContent).toContain('custos$ ok');
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
      vi.useRealTimers();
    }
  });
});

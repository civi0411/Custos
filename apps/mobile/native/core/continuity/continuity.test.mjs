import test from 'node:test';
import assert from 'node:assert/strict';

import { parsePairingQrUri, deriveSasCode } from './pairingSas.ts';
import { MobileKeyHolder } from './keyHolder.ts';
import { summarizeBundleManifest } from './bundleViewer.ts';
import { OfflinePermitQueue, canonicalPermitSigningString } from './permitSigner.ts';

test('parsePairingQrUri and deriveSasCode produce deterministic 6-char SAS', () => {
  const uri = 'custos://pair?v=1&host=h1&ep=http://127.0.0.1:3000&t=tok9&ed=abcd&x=ef01';
  const parsed = parsePairingQrUri(uri);
  assert.equal(parsed.hostNodeId, 'h1');
  assert.equal(parsed.ticket, 'tok9');
  const sas1 = deriveSasCode(parsed.hostEd25519PkHex, 'mob123', parsed.ticket);
  const sas2 = deriveSasCode(parsed.hostEd25519PkHex, 'mob123', parsed.ticket);
  assert.match(sas1, /^[0-9A-Z]{3}-[0-9A-Z]{3}$/);
  assert.equal(sas1, sas2);
});

test('MobileKeyHolder tracks active epoch and clears revoked epoch fail-closed', () => {
  const holder = new MobileKeyHolder();
  holder.storeEpochKey({ deviceId: 'm1', epoch: 1, wrappedKeyB64: 'k1', revoked: false });
  holder.storeEpochKey({ deviceId: 'm1', epoch: 2, wrappedKeyB64: 'k2', revoked: false });
  assert.equal(holder.getActiveEpochKey()?.epoch, 2);
  holder.revokeEpoch(2);
  assert.equal(holder.getActiveEpochKey(), null);
});

test('summarizeBundleManifest normalizes legacy coding alias and counts deltas', () => {
  const summary = summarizeBundleManifest('deadbeef', {
    workbench: 'coding',
    workspace_id: 'ws_1',
    head_oid: 'abc123',
    uncommitted_deltas: [{ path: 'src/lib.rs' }],
    created_at_ms: 42,
  });
  assert.equal(summary.workbench, 'engineering');
  assert.equal(summary.deltaCount, 1);
});

test('OfflinePermitQueue builds canonical signing string and flushes on reconnect', async () => {
  const q = new OfflinePermitQueue();
  const base = {
    permit_id: 'p1',
    host_node_id: 'h1',
    frontier_digest: 'fd1',
    decision: 'allow',
    capability_mask: 3,
    approved_at_ms: 100,
    mobile_device_id: 'm1',
  };
  assert.equal(canonicalPermitSigningString(base), 'p1|h1|fd1|allow|3|100|m1');
  q.enqueue({ ...base, sig_hex: '00' });
  assert.equal(q.size(), 1);
  const flushed = await q.flush(async () => true);
  assert.equal(flushed, 1);
  assert.equal(q.size(), 0);
});

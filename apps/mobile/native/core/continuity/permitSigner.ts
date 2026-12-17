export interface SignedPermitApprovalPayload {
  permit_id: string;
  host_node_id: string;
  frontier_digest: string;
  decision: 'allow' | 'deny';
  capability_mask: number;
  approved_at_ms: number;
  mobile_device_id: string;
  sig_hex: string;
}

export function canonicalPermitSigningString(
  p: Omit<SignedPermitApprovalPayload, 'sig_hex'>,
): string {
  return [
    p.permit_id,
    p.host_node_id,
    p.frontier_digest,
    p.decision,
    String(p.capability_mask),
    String(p.approved_at_ms),
    p.mobile_device_id,
  ].join('|');
}

export class OfflinePermitQueue {
  private readonly pending: SignedPermitApprovalPayload[] = [];

  enqueue(approval: SignedPermitApprovalPayload): void {
    this.pending.push(approval);
  }

  size(): number {
    return this.pending.length;
  }

  async flush(
    sender: (item: SignedPermitApprovalPayload) => Promise<boolean>,
  ): Promise<number> {
    let sent = 0;
    while (this.pending.length > 0) {
      const next = this.pending[0];
      const ok = await sender(next);
      if (!ok) break;
      this.pending.shift();
      sent += 1;
    }
    return sent;
  }
}

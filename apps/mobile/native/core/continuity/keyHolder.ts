export interface MobileEpochKeyRecord {
  deviceId: string;
  epoch: number;
  wrappedKeyB64: string;
  revoked: boolean;
}

export class MobileKeyHolder {
  private readonly records = new Map<number, MobileEpochKeyRecord>();
  private currentEpoch = 0;

  storeEpochKey(record: MobileEpochKeyRecord): void {
    if (record.revoked) {
      this.records.delete(record.epoch);
      return;
    }
    this.records.set(record.epoch, record);
    if (record.epoch > this.currentEpoch) {
      this.currentEpoch = record.epoch;
    }
  }

  getActiveEpochKey(): MobileEpochKeyRecord | null {
    if (this.currentEpoch === 0) return null;
    const rec = this.records.get(this.currentEpoch);
    return rec && !rec.revoked ? rec : null;
  }

  revokeEpoch(epoch: number): void {
    const existing = this.records.get(epoch);
    if (existing) {
      this.records.set(epoch, { ...existing, revoked: true });
    }
    if (epoch === this.currentEpoch) {
      this.currentEpoch = 0;
    }
  }
}

import React from 'react';
import type { ProviderQuotaSnapshot } from '@/types/provider_types';

export const summarizeQuotaStatus = (status: ProviderQuotaSnapshot['status'], detail = ''): string => {
  const normalized = detail.toLowerCase();
  if (status === 'unsupported') return 'This provider does not report quota windows.';
  if (status === 'not_applicable') return 'Provider quota does not apply to this account.';
  if (status === 'available') return 'No quota windows were reported.';
  if (/credential|reconnect|auth|unauthori/.test(normalized)) return 'Reconnect this account to refresh quota.';
  if (/service|validation|timeout|timed out|network|fetch/.test(normalized)) return 'Quota service is unavailable.';
  return 'Quota data is currently unavailable.';
};

export const QuotaDiagnostics: React.FC<{ quota: ProviderQuotaSnapshot }> = ({ quota }) => {
  const detail = quota.error || quota.message;
  if (!detail) return null;
  return (
    <details className="mt-1 text-[10px] text-fg-subtle">
      <summary className="w-fit cursor-pointer hover:text-fg-muted">Diagnostic details</summary>
      <p className="mt-1 break-words">{detail}</p>
    </details>
  );
};

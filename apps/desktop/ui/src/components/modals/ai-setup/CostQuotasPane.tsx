import React from 'react';
import { UsageMonitor } from '../providers/UsageMonitor';

/** Usage is daemon-backed; an unenforced budget is not a setting. */
export const CostQuotasPane: React.FC = () => (
  <div className="space-y-4">
    <UsageMonitor />
  </div>
);

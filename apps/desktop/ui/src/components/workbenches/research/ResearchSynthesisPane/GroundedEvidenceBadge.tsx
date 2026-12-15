import React from 'react';
import { ShieldCheck, AlertTriangle } from 'lucide-react';

interface GroundedEvidenceBadgeProps {
  claimsCount: number;
  recipesCount: number;
  enforceVerification: boolean;
  violationsCount: number;
}

export const GroundedEvidenceBadge: React.FC<GroundedEvidenceBadgeProps> = ({
  claimsCount,
  recipesCount,
  enforceVerification,
  violationsCount,
}) => {
  const isGrounded = enforceVerification && violationsCount === 0 && (claimsCount > 0 || recipesCount > 0);
  return (
    <div
      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] ${
        isGrounded
          ? 'border-task-active/30 bg-task-active/8 text-task-active'
          : 'border-task-blocked/30 bg-task-blocked/8 text-task-blocked'
      }`}
    >
      <div className="flex items-center gap-1.5 font-medium">
        {isGrounded ? <ShieldCheck className="h-3.5 w-3.5 shrink-0" /> : <AlertTriangle className="h-3.5 w-3.5 shrink-0" />}
        <span>
          {isGrounded
            ? `Grounded Synthesis Ready (${claimsCount} claims, ${recipesCount} recipes)`
            : violationsCount > 0
              ? `${violationsCount} verification violation(s) blocking handoff`
              : 'Attach verified claims or recipes to enable grounded handoff'}
        </span>
      </div>
      <span className="font-mono text-[10px] opacity-80">
        {enforceVerification ? 'STRICT-GROUNDED' : 'ADVISORY'}
      </span>
    </div>
  );
};

import React from 'react';

export interface MascotIconProps {
  className?: string;
  size?: number | string;
}

const makeOwlIcon = (src: string, displayName: string): React.FC<MascotIconProps> => {
  const OwlIcon: React.FC<MascotIconProps> = ({ className = 'size-4', size }) => (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      draggable={false}
      width={typeof size === 'number' ? size : undefined}
      height={typeof size === 'number' ? size : undefined}
      className={`object-contain shrink-0 select-none ${className}`}
    />
  );
  OwlIcon.displayName = displayName;
  return OwlIcon;
};

export const CopilotOwlIcon = makeOwlIcon('/assets/owl-copilot.png', 'CopilotOwlIcon');
export const CodingOwlIcon = makeOwlIcon('/assets/owl-coding.png', 'CodingOwlIcon');
export const ResearchOwlIcon = makeOwlIcon('/assets/owl-research.png', 'ResearchOwlIcon');
export const QuantOwlIcon = makeOwlIcon('/assets/owl-quant.png', 'QuantOwlIcon');

export const WorkbenchOwlIcon: React.FC<{ workbench?: string; className?: string }> = ({
  workbench,
  className = 'size-4',
}) => {
  switch (workbench) {
    case 'copilot':
    case 'assistant':
      return <CopilotOwlIcon className={className} />;
    case 'research':
      return <ResearchOwlIcon className={className} />;
    case 'quant':
      return <QuantOwlIcon className={className} />;
    case 'engineering':
    case 'coding':
    case 'code':
    default:
      return <CodingOwlIcon className={className} />;
  }
};

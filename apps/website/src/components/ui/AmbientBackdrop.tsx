import React from 'react';

interface AmbientBackdropProps {
  variant?: 'hero' | 'banner';
}

interface MoteSpec {
  left: string;
  top: string;
  size: number;
  dur: string;
  delay: string;
  tone: 'primary' | 'secondary';
}

const HERO_MOTES: MoteSpec[] = [
  { left: '12%', top: '14%', size: 5, dur: '7.4s', delay: '0s', tone: 'primary' },
  { left: '22%', top: '34%', size: 4, dur: '8.6s', delay: '1.1s', tone: 'secondary' },
  { left: '34%', top: '10%', size: 4, dur: '6.8s', delay: '2.2s', tone: 'primary' },
  { left: '66%', top: '12%', size: 5, dur: '7.9s', delay: '0.7s', tone: 'primary' },
  { left: '78%', top: '28%', size: 4, dur: '8.3s', delay: '1.8s', tone: 'secondary' },
  { left: '88%', top: '16%', size: 5, dur: '7.1s', delay: '2.9s', tone: 'primary' },
  { left: '16%', top: '56%', size: 3.5, dur: '9.1s', delay: '1.4s', tone: 'secondary' },
  { left: '84%', top: '52%', size: 3.5, dur: '8.8s', delay: '0.4s', tone: 'primary' },
];

const BANNER_MOTES: MoteSpec[] = [
  { left: '10%', top: '22%', size: 4.5, dur: '7.2s', delay: '0.2s', tone: 'primary' },
  { left: '24%', top: '68%', size: 3.5, dur: '8.4s', delay: '1.5s', tone: 'secondary' },
  { left: '36%', top: '18%', size: 4, dur: '6.9s', delay: '2.4s', tone: 'primary' },
  { left: '64%', top: '16%', size: 4.5, dur: '7.6s', delay: '0.9s', tone: 'primary' },
  { left: '76%', top: '64%', size: 3.5, dur: '8.2s', delay: '2.0s', tone: 'secondary' },
  { left: '89%', top: '26%', size: 4.5, dur: '7.5s', delay: '1.2s', tone: 'primary' },
  { left: '18%', top: '44%', size: 3.5, dur: '8.9s', delay: '2.8s', tone: 'secondary' },
  { left: '82%', top: '42%', size: 4, dur: '7.8s', delay: '0.5s', tone: 'primary' },
];

export const AmbientBackdrop: React.FC<AmbientBackdropProps> = ({ variant = 'hero' }) => {
  const motes = variant === 'hero' ? HERO_MOTES : BANNER_MOTES;

  return (
    <div
      aria-hidden="true"
      className="custos-ambient-layer pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      <span
        className="custos-ambient-orb"
        style={
          {
            left: variant === 'hero' ? '14%' : '8%',
            top: variant === 'hero' ? '4%' : '10%',
            width: variant === 'hero' ? '190px' : '150px',
            height: variant === 'hero' ? '190px' : '150px',
            backgroundColor: 'var(--c-mote-orb-a)',
            '--mote-dur': '10.5s',
            '--mote-delay': '0s',
          } as React.CSSProperties
        }
      />
      <span
        className="custos-ambient-orb"
        style={
          {
            right: variant === 'hero' ? '14%' : '10%',
            top: variant === 'hero' ? '8%' : '18%',
            width: variant === 'hero' ? '175px' : '140px',
            height: variant === 'hero' ? '175px' : '140px',
            backgroundColor: 'var(--c-mote-orb-b)',
            '--mote-dur': '11.8s',
            '--mote-delay': '1.6s',
          } as React.CSSProperties
        }
      />

      {motes.map((mote, idx) => (
        <span
          key={idx}
          className="custos-ambient-mote"
          style={
            {
              left: mote.left,
              top: mote.top,
              width: `${mote.size}px`,
              height: `${mote.size}px`,
              backgroundColor:
                mote.tone === 'primary' ? 'var(--c-mote-primary)' : 'var(--c-mote-secondary)',
              '--mote-dur': mote.dur,
              '--mote-delay': mote.delay,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';

interface RevealProps {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}

type RevealPhase = 'idle' | 'pending' | 'shown';

export const Reveal: React.FC<RevealProps> = ({ children, delay = 0, className = '' }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [phase, setPhase] = useState<RevealPhase>('idle');

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }

    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return undefined;
    }

    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.92) {
      return undefined;
    }

    setPhase('pending');

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setPhase('shown');
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const phaseClass =
    phase === 'pending'
      ? 'custos-reveal custos-reveal-pending'
      : phase === 'shown'
        ? 'custos-reveal custos-reveal-in'
        : '';

  const style =
    phase === 'shown' && delay > 0
      ? ({ '--reveal-delay': `${delay}ms` } as React.CSSProperties)
      : undefined;

  return (
    <div
      ref={ref}
      style={style}
      className={`${phaseClass} ${className}`.trim() || undefined}
    >
      {children}
    </div>
  );
};

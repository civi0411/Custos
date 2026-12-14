/**
 * Shared Animate UI motion tokens (Path C: springs, curves, scales) for Custos Desktop UI.
 * All durations and springs respect `<MotionConfig reducedMotion={...}>` at the app root.
 */
export const SPRING_PRESS = {
  type: 'spring' as const,
  stiffness: 550,
  damping: 30,
  restSpeed: 10,
};

export const SPRING_POP = {
  type: 'spring' as const,
  stiffness: 400,
  damping: 29,
};

export const SPRING_DIALOG = {
  type: 'spring' as const,
  stiffness: 150,
  damping: 25,
};

export const SPRING_TOAST = {
  type: 'spring' as const,
  stiffness: 280,
  damping: 24,
};

export const SPRING_SELECTION = {
  type: 'spring' as const,
  stiffness: 300,
  damping: 30,
};

export const TRANSITION_MENU = {
  duration: 0.18,
  ease: [0.215, 0.61, 0.355, 1] as const,
};

export const TRANSITION_DISMISS = {
  duration: 0.14,
  ease: [0.33, 0.17, 0.67, 0.5] as const,
};

export const TRANSITION_COLLAPSE = {
  duration: 0.24,
  ease: [0.77, 0, 0.175, 1] as const,
};

export const TRANSITION_SWAP = {
  duration: 0.15,
  ease: [0.23, 1, 0.32, 1] as const,
};

export const PRESS_TAP = { scale: 0.97 };
export const CARD_TAP = { scale: 0.985 };

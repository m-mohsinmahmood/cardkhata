/** Shared motion helpers. Curves match the --ck-ease-* tokens in theme/tokens.scss. */

export const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
export const EASE_IN = 'cubic-bezier(0.55, 0, 1, 0.45)';
export const EASE_SPRING = 'cubic-bezier(0.34, 1.4, 0.64, 1)';

/** The phone's "Remove animations" setting (or the desktop equivalent). */
export function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Velocity tilt: how far a dragged row leans, in degrees, for a horizontal
 * speed in px/ms (positive = moving right, which leans it clockwise).
 */
export function tiltFor(velocityPxPerMs: number, maxDeg = 2.5, gain = 1.4): number {
  const deg = clamp(velocityPxPerMs * gain, -maxDeg, maxDeg);
  return Math.abs(deg) < 0.05 ? 0 : Math.round(deg * 100) / 100;
}

/**
 * Magnetic pull: how far a button follows a pointer at (dx, dy) from its
 * centre. The pull grows with distance (capped at `max` px), holds steady out
 * to 60 % of `radius`, then fades to nothing at `radius`.
 */
export function magneticOffset(
  dx: number,
  dy: number,
  radius: number,
  strength = 0.3,
  max = 10,
): { x: number; y: number } {
  const dist = Math.hypot(dx, dy);
  if (dist === 0 || dist >= radius) {
    return { x: 0, y: 0 };
  }
  const fade = dist <= radius * 0.6 ? 1 : (radius - dist) / (radius * 0.4);
  const pull = Math.min(max, dist * strength) * fade;
  const round = (n: number): number => Math.round(n * 10) / 10 || 0;
  return { x: round((dx / dist) * pull), y: round((dy / dist) * pull) };
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface MenuPlacement {
  left: number;
  top: number;
  maxHeight: number;
  /** transform-origin inside the menu: the centre of the button that opened it. */
  originX: number;
  originY: number;
  above: boolean;
}

/**
 * Origin-aware menu: sit under (or, without room, over) the trigger, aligned
 * to whichever of its edges is nearer the middle of the screen, and grow out
 * of the trigger's centre.
 */
export function placeMenu(
  trigger: Box,
  menu: { width: number; height: number },
  viewport: { width: number; height: number },
  margin = 8,
  gap = 6,
): MenuPlacement {
  const centreX = trigger.left + trigger.width / 2;
  const centreY = trigger.top + trigger.height / 2;
  const width = Math.min(menu.width, viewport.width - margin * 2);
  const alignRight = centreX > viewport.width / 2;
  const left = clamp(
    alignRight ? trigger.left + trigger.width - width : trigger.left,
    margin,
    viewport.width - margin - width,
  );

  const below = viewport.height - (trigger.top + trigger.height) - gap - margin;
  const aboveSpace = trigger.top - gap - margin;
  const above = menu.height > below && aboveSpace > below;
  const maxHeight = Math.max(0, above ? aboveSpace : below);
  const height = Math.min(menu.height, maxHeight);
  const top = above ? trigger.top - gap - height : trigger.top + trigger.height + gap;

  return {
    left: Math.round(left),
    top: Math.round(top),
    maxHeight: Math.floor(maxHeight),
    originX: Math.round(clamp(centreX - left, 0, width)),
    originY: Math.round(centreY - top),
    above,
  };
}

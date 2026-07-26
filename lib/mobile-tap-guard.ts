export const MOBILE_SCROLL_THRESHOLD_PX = 10;
export const MOBILE_CLICK_SUPPRESSION_MS = 450;

export type TouchPoint = {
  x: number;
  y: number;
};

export function isScrollGesture(
  start: TouchPoint,
  current: TouchPoint,
  threshold = MOBILE_SCROLL_THRESHOLD_PX,
) {
  return (
    Math.abs(current.x - start.x) >= threshold ||
    Math.abs(current.y - start.y) >= threshold
  );
}

export function shouldSuppressTap(suppressUntil: number, now = Date.now()) {
  return now < suppressUntil;
}

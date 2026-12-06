/** How long after lifting the finger the browser may still send that touch's click. */
const TRAILING_CLICK_MILLISECONDS = 400;

/**
 * Whether a click is the one the browser sends for a finger lifted at `gestureEndedAt`. Keyboard
 * activation reports no clicks, so it never is.
 */
export function isTrailingClick(event: MouseEvent, gestureEndedAt: number): boolean {
	return event.detail !== 0 && event.timeStamp - gestureEndedAt <= TRAILING_CLICK_MILLISECONDS;
}

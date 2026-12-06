/**
 * Watches for a second finger anywhere on the page while a one-finger gesture is under way, since
 * that means a pinch instead.
 */
export class SecondTouchWatcher {
	private trackedPointerId: number | null = null;
	private readonly onSecondTouch: () => void;

	constructor(onSecondTouch: () => void) {
		this.onSecondTouch = onSecondTouch;
	}

	start(pointerId: number): void {
		this.trackedPointerId = pointerId;
		document.addEventListener('pointerdown', this.handlePointerDown, true);
	}

	stop(): void {
		document.removeEventListener('pointerdown', this.handlePointerDown, true);
	}

	private readonly handlePointerDown = (event: PointerEvent): void => {
		if (event.pointerType === 'touch' && event.pointerId !== this.trackedPointerId) {
			this.onSecondTouch();
		}
	};
}

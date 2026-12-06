/** The part of the window the reader can see, which the on-screen keyboard and pinch zoom shrink. */
export class VisibleViewport {
	static height(): number {
		return window.visualViewport?.height ?? window.innerHeight;
	}

	/**
	 * Calls `listener` when the visible area changes size, as when the keyboard opens or the phone
	 * turns. Returns a function that stops listening.
	 */
	static onResize(listener: () => void): () => void {
		const viewport = window.visualViewport;
		if (!viewport) return () => {};
		viewport.addEventListener('resize', listener, { passive: true });
		return () => viewport.removeEventListener('resize', listener);
	}

	/**
	 * Calls `listener` when the visible area or the page's content changes size, and once soon after
	 * it starts. Returns a function that stops listening.
	 */
	static onLayoutChange(listener: () => void): () => void {
		const pageResizeObserver = new ResizeObserver(() => listener());
		pageResizeObserver.observe(document.body);
		const stopViewportListener = VisibleViewport.onResize(listener);
		return () => {
			pageResizeObserver.disconnect();
			stopViewportListener();
		};
	}
}

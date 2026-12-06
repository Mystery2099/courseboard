import type { Attachment } from 'svelte/attachments';
import { VisibleViewport } from './VisibleViewport.ts';

/**
 * Keeps a bottom-pinned element above the on-screen keyboard. Safari on iOS and Chrome on Android
 * lay the keyboard over the page instead of shrinking it, so `bottom: 0` alone ends up underneath.
 * Sets `--keyboard-inset` on the page to the keyboard's height, so scrolling can clear it too, and
 * `data-keyboard-open` on the element while it shows.
 */
export const stayAboveOnScreenKeyboard: Attachment<HTMLElement> = (element) => {
	const viewport = window.visualViewport;
	if (!viewport) return;
	const root = document.documentElement;
	const update = () => {
		// The gap between the visible area and the page's bottom edge: the keyboard, or while
		// pinch-zoomed the part of the page below the view, so the bar stays where the reader looks.
		const keyboardInset = Math.max(
			0,
			Math.round(window.innerHeight - viewport.height - viewport.offsetTop)
		);
		root.style.setProperty('--keyboard-inset', `${keyboardInset}px`);
		element.toggleAttribute('data-keyboard-open', keyboardInset > 0);
	};
	update();
	const stopResizeListener = VisibleViewport.onResize(update);
	viewport.addEventListener('scroll', update, { passive: true });
	return () => {
		stopResizeListener();
		viewport.removeEventListener('scroll', update);
		root.style.removeProperty('--keyboard-inset');
	};
};

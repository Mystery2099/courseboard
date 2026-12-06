import { tick, untrack } from 'svelte';
import type { ThreadPostLoader } from './ThreadPostLoader.svelte.ts';
import type { ThreadReplyComposers } from './ThreadReplyComposers.svelte.ts';

/**
 * A disabled control, such as the Lock button waiting for its request, is never one the swap
 * displaced, and measuring it would make the browser move focus off it.
 */
const isStillShown = (element: Element) =>
	element.matches(':disabled') || element.getClientRects().length > 0;

/**
 * Keeps focus on the page when a thread's reply bar is swapped for a notice, or back. When the
 * swap removes or hides the focused element, focus moves to whatever took its place. Create it
 * while a component initializes, since it runs effects there.
 */
export class ReplyComposerSwapFocus {
	lockedNotice = $state<HTMLElement | null>(null);
	closedNotice = $state<HTMLElement | null>(null);

	#wasLocked: boolean;

	constructor(
		private readonly postLoader: ThreadPostLoader,
		private readonly composers: ThreadReplyComposers
	) {
		this.#wasLocked = untrack(() => postLoader.post.isLocked);

		// Locking or unlocking, from here or elsewhere, swaps the reply bar for the locked
		// notice, even when focus is in a control in the phone's navigation dock.
		$effect.pre(() => {
			const isLocked = this.postLoader.post.isLocked;
			if (isLocked === this.#wasLocked) return;
			this.#wasLocked = isLocked;
			const focusedBeforeSwap = document.activeElement;
			if (!focusedBeforeSwap || focusedBeforeSwap === document.body) return;
			void tick().then(() => {
				if (focusedBeforeSwap.isConnected && isStillShown(focusedBeforeSwap)) return;
				if (isLocked) {
					this.lockedNotice?.focus();
					return;
				}
				this.composers.dockedReplyComposer?.focus();
			});
		});

		// A live removal or deletion swaps the reply bar for a notice; focus follows when it was in it.
		$effect.pre(() => {
			if (!this.postLoader.isClosed) return;
			const focusedBeforeSwap = untrack(() => document.activeElement);
			if (!focusedBeforeSwap || focusedBeforeSwap === document.body) return;
			void tick().then(() => {
				if (!focusedBeforeSwap.isConnected || !isStillShown(focusedBeforeSwap)) {
					this.closedNotice?.focus();
				}
			});
		});
	}
}

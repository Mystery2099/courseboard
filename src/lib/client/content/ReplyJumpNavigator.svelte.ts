import { onDestroy, tick } from 'svelte';
import { ScrollTargetReveal } from '#lib/client/navigation/ScrollTargetReveal.ts';
import { ReplyElement } from './ReplyElement.ts';
import type { ThreadReplyLoader } from './ThreadReplyLoader.svelte.ts';

export type ReplyJump = 'accepted-answer' | 'latest-reply';

/**
 * Jumps to the accepted answer or the latest reply, loading pages until it is drawn. Create it
 * while a component initializes, since it stops when that component is destroyed.
 */
export class ReplyJumpNavigator {
	/**
	 * The jump loading pages, if any. One runs at a time, so two can't fetch the same page or fight
	 * over focus. Its buttons are only `aria-disabled` meanwhile, so focus stays on the one pressed.
	 */
	loadingJump = $state<ReplyJump | null>(null);
	/** Where focus goes when a page fails, since the failure is shown and retried there. */
	loadMoreRepliesButton = $state<HTMLElement | null>(null);

	#isThreadOpen = true;

	constructor(private readonly replyLoader: ThreadReplyLoader) {
		onDestroy(() => (this.#isThreadOpen = false));
	}

	jumpToAcceptedReply(acceptedReplyId: string): void {
		void this.#jumpToReply(
			'accepted-answer',
			() => ReplyElement.isRendered(acceptedReplyId),
			() => acceptedReplyId
		);
	}

	/** Every remaining page is loaded first, since the newest reply may be on any of them. */
	jumpToLatestReply(): void {
		void this.#jumpToReply(
			'latest-reply',
			() => false,
			() => this.replyLoader.latestRenderedReply?.id
		);
	}

	/**
	 * Loads pages until the target reply is drawn, then goes to it. If a page fails, focus goes to
	 * Load more replies, where the failure is shown and the load can be retried. A reader who moved
	 * focus elsewhere during the load, such as into the reply field, is left there.
	 */
	async #jumpToReply(
		jump: ReplyJump,
		isTargetRendered: () => boolean,
		findTargetReplyId: () => string | undefined
	): Promise<void> {
		if (this.loadingJump) return;
		this.loadingJump = jump;
		// A reader who moves focus away during the load, even by clicking text, keeps it there. Focus
		// that leaves with the pressed button, as it disappears, doesn't count.
		const focusedElementAtStart = document.activeElement;
		let didReaderMoveFocus = false;
		const noteFocusMove = () =>
			(didReaderMoveFocus ||= focusedElementAtStart?.isConnected ?? false);
		focusedElementAtStart?.addEventListener('focusout', noteFocusMove);
		let isLoaded: boolean;
		try {
			// Stops once the reader leaves the thread, after any page already requested.
			isLoaded = await this.replyLoader.loadRemainingPages(
				() => !this.#isThreadOpen || isTargetRendered()
			);
		} finally {
			this.loadingJump = null;
		}
		if (!this.#isThreadOpen) return;
		await tick();
		focusedElementAtStart?.removeEventListener('focusout', noteFocusMove);
		const focusedElement = document.activeElement;
		const isFocusWhereReaderLeftIt =
			!didReaderMoveFocus &&
			(focusedElement === focusedElementAtStart || focusedElement === document.body);
		if (!isFocusWhereReaderLeftIt) return;
		if (!isLoaded) {
			if (this.loadMoreRepliesButton) {
				ScrollTargetReveal.reveal(this.loadMoreRepliesButton, { moveFocus: true });
			}
			return;
		}
		const targetReplyId = findTargetReplyId();
		if (targetReplyId) ReplyElement.reveal(targetReplyId);
	}
}

import { goto } from '$app/navigation';
import { page } from '$app/state';
import type { ReplyResponse } from '#lib/contracts/PostContract.ts';

/**
 * Opens and closes a thread's reply action sheet through a shallow history entry for the same
 * page, so the phone's Back gesture closes it instead of leaving the thread. Create it while a
 * component initializes, since it runs an effect there.
 */
export class ReplyActionSheetHistory {
	// Kept after the sheet closes, so its contents stay put while it slides away.
	reply = $state<ReplyResponse | null>(null);
	opener = $state<HTMLElement | null>(null);
	readonly isOpen = $derived(
		this.reply !== null && page.state.replyActionsReplyId === this.reply.id
	);

	// A swipe can report the close twice before Back lands, and a second Back would leave the thread.
	#isClosing = false;

	/** `threadPath` is the thread's resolved path, which the sheet's history entry keeps. */
	constructor(private readonly threadPath: () => string) {
		$effect(() => {
			if (page.state.replyActionsReplyId === undefined) this.#isClosing = false;
		});
	}

	open(reply: ReplyResponse, opener: HTMLElement): void {
		// The pending Back would pop the entry this open writes into.
		if (this.#isClosing) return;
		this.reply = reply;
		this.opener = opener;
		// Resolved by the caller; the query and fragment stay so the address doesn't change.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		void goto(`${this.threadPath()}${page.url.search}${page.url.hash}`, {
			state: { ...page.state, replyActionsReplyId: reply.id },
			shallow: true,
			replace: page.state.replyActionsReplyId !== undefined
		});
	}

	close(): void {
		if (!page.state.replyActionsReplyId || this.#isClosing) return;
		this.#isClosing = true;
		history.back();
	}
}

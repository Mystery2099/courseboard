import { getReplyDeletions } from './ReplyDeletions.svelte.ts';
import { onDestroy, untrack } from 'svelte';
import { m } from '#lib/paraglide/messages.js';
import type { ReplyResponse } from '#lib/contracts/PostContract.ts';
import { getCourseActivityNotices } from '#lib/client/realtime/CourseActivityNotices.svelte.ts';
import { NewActivityReveal } from '#lib/client/realtime/NewActivityReveal.svelte.ts';
import { ReaderPosition } from '#lib/client/realtime/ReaderPosition.ts';
import { formatAuthorName, replyIdsOf } from './PostPresentation.ts';
import { ReplyElement } from './ReplyElement.ts';
import type { ThreadReplyLoader } from './ThreadReplyLoader.svelte.ts';

/**
 * Replies announced live for a thread. They wait behind a notice, unless the reader is following
 * the end of the thread, when they appear directly and are announced to screen readers instead.
 * Create it while a component initializes, since it runs effects there.
 */
export class NewReplyArrivals {
	readonly reveal = new NewActivityReveal();
	/** Read out by a polite live region, since focus stays put when replies appear directly. */
	announcement = $state('');
	isShowingArrivedReplies = $state(false);

	readonly #deletions = getReplyDeletions();
	readonly #courseActivityNotices = getCourseActivityNotices();
	readonly #unshownAnnouncedReplyIds = $derived.by(() =>
		this.#courseActivityNotices
			.findNewReplyIds(this.postId, replyIdsOf(this.replyLoader.shownReplies))
			.filter((id) => !this.#deletions.ids.has(id))
	);
	/** While older pages are still unloaded, new replies arrive through Load more replies instead. */
	readonly newReplyIds = $derived.by(() =>
		this.replyLoader.hasNextPage ? [] : this.#unshownAnnouncedReplyIds
	);

	/** Bookkeeping for the arrival effect, not state anything renders. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	readonly #seenNewReplyIds = new Set<string>();
	/** Whether the reader was at the end when a reply arrived during the last load. */
	#wasFollowingArrivalDuringLoad = false;
	#isThreadOpen = true;
	#announcementTimer: ReturnType<typeof setTimeout> | undefined;

	/** `ownReplies` lists the replies this account sent from here, which are never announced. */
	constructor(
		private readonly postId: string,
		private readonly replyLoader: ThreadReplyLoader,
		private readonly ownReplies: () => ReplyResponse[]
	) {
		// Replies already waiting when the thread opens, such as on a return to it, stay behind the notice.
		for (const replyId of untrack(() => this.#unshownAnnouncedReplyIds)) {
			this.#seenNewReplyIds.add(replyId);
		}
		onDestroy(() => {
			this.#isThreadOpen = false;
			clearTimeout(this.#announcementTimer);
		});

		// Before rendering, so the notice never flashes for replies about to appear. Arrivals are
		// recorded even while older pages are unloaded, so one isn't taken as new once they load.
		$effect.pre(() => {
			const replyIds = this.#unshownAnnouncedReplyIds;
			untrack(() => {
				const hasArrival = replyIds.some((replyId) => !this.#seenNewReplyIds.has(replyId));
				for (const replyId of replyIds) this.#seenNewReplyIds.add(replyId);
				if (!hasArrival || this.replyLoader.hasNextPage) return;
				const isFollowing = ReaderPosition.isFollowingPageEnd();
				if (this.reveal.isShowing) this.#wasFollowingArrivalDuringLoad ||= isFollowing;
				else if (isFollowing) void this.#showArrivedReplies();
			});
		});
	}

	/** Refetches the thread, then moves focus to the first reply shown. */
	async showNewReplies(): Promise<void> {
		const announcedReplyIds = this.newReplyIds;
		await this.reveal.reveal(
			() => this.replyLoader.loadNewReplies(),
			() => {
				const firstNewReply = this.replyLoader.shownReplies.find((reply) =>
					announcedReplyIds.includes(reply.id)
				);
				return firstNewReply && ReplyElement.elementId(firstNewReply.id);
			}
		);
		// Focus has moved into the replies, so nothing that arrived during this load appears directly.
		this.#wasFollowingArrivalDuringLoad = false;
	}

	async #showArrivedReplies(): Promise<void> {
		this.#wasFollowingArrivalDuringLoad = false;
		const pageHeightBeforeLoad = document.documentElement.scrollHeight;
		const replyIdsBeforeLoad = replyIdsOf(this.replyLoader.shownReplies);
		this.isShowingArrivedReplies = true;
		try {
			await this.reveal.reveal(() => this.replyLoader.loadNewReplies());
		} finally {
			this.isShowingArrivedReplies = false;
		}
		if (!this.#isThreadOpen) return;
		// A reader who scrolled away from the end or started typing during the load stays put.
		const isStillFollowing =
			ReaderPosition.isReading() && ReaderPosition.isNearPageEnd(pageHeightBeforeLoad);
		if (isStillFollowing) ReaderPosition.scrollToPageEnd();
		const ownReplyIds = replyIdsOf(this.ownReplies());
		this.#announce(
			this.replyLoader.shownReplies.filter(
				(reply) => !replyIdsBeforeLoad.has(reply.id) && !ownReplyIds.has(reply.id)
			)
		);
		if (this.#wasFollowingArrivalDuringLoad && isStillFollowing && this.newReplyIds.length > 0) {
			void this.#showArrivedReplies();
		}
	}

	#announce(arrivedReplies: ReplyResponse[]): void {
		if (arrivedReplies.length === 0) return;
		// Check again when the live region updates. A deletion can arrive during the delay.
		clearTimeout(this.#announcementTimer);
		this.announcement = '';
		this.#announcementTimer = setTimeout(() => {
			const visible = arrivedReplies.filter(
				(reply) => !reply.isDeleted && !this.replyLoader.isDeleted(reply.id)
			);
			if (visible.length === 0) return;
			this.announcement =
				visible.length === 1
					? m.realtime_new_reply_from({ name: formatAuthorName(visible[0].author) })
					: m.realtime_new_replies_shown({ count: visible.length });
		}, 100);
	}
}

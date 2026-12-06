import { tick, untrack } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import type { AccountLocalData } from '#lib/client/AccountLocalData.ts';
import { onAccountChange } from '#lib/client/AccountChange.svelte.ts';
import type { ReplyResponse } from '#lib/contracts/PostContract.ts';
import type { ImageAttachment } from '#lib/contracts/ImageContract.ts';
import { ComposerDraftTarget } from './ComposerDrafts.svelte.ts';
import { ComposerImageUploads } from './ComposerImageUploads.svelte.ts';
import { formatAuthorName } from './PostPresentation.ts';
import type { ReplySubmissionQueue } from './ReplySubmissionQueue.svelte.ts';

/** A reply being answered. Nested replies are answered in their branch, under the top-level reply. */
export interface ReplyTarget {
	replyId: string;
	parentReplyId: string;
	authorName: string;
}

/** The composer component a thread shows; it only needs to take focus. */
export interface FocusableComposer {
	focus(): void;
}

/**
 * The thread's docked reply bar, which writes either a reply to the thread or, while a reply is
 * being answered, a reply in that reply's branch. Tracks the reply being answered, keeps each
 * draft and its images, and sends replies. Create it while a component initializes, since it runs
 * effects there.
 */
export class ThreadReplyComposers {
	replyTarget = $state<ReplyTarget | null>(null);

	readonly threadReplyDraft = $derived.by(() =>
		this.accountLocalData.composerDrafts.open(ComposerDraftTarget.threadReply(this.postId))
	);
	readonly branchReplyDraft = $derived.by(() =>
		this.replyTarget
			? this.accountLocalData.composerDrafts.open(
					ComposerDraftTarget.branchReply(this.postId, this.replyTarget.parentReplyId)
				)
			: null
	);
	/** Sends to the reply being answered now, so a send that waits for its uploads keeps its target. */
	readonly sendToReplyTarget = $derived.by(() => {
		const target = this.replyTarget;
		return (bodyMarkdown: string, images: ImageAttachment[]) =>
			this.sendReply(bodyMarkdown, images, target);
	});
	// Images follow the reply being answered rather than its branch, so images chosen for one reply
	// are never sent with another.
	readonly threadReplyImages = new ComposerImageUploads();
	branchReplyImages = $state(new ComposerImageUploads());

	dockedReplyComposer = $state<FocusableComposer | null>(null);

	#branchReplyImagesTarget: ReplyTarget | null = null;
	/**
	 * By branch, the images of a reply to someone that was sent before the bar moved on: still
	 * uploading, or failed and waiting for a retry.
	 */
	readonly #sentBranchReplyImages = new SvelteMap<string, ComposerImageUploads>();

	constructor(
		private readonly postId: string,
		private readonly accountLocalData: AccountLocalData,
		private readonly submissionQueue: () => ReplySubmissionQueue
	) {
		// Another account never sends images this one chose.
		onAccountChange(accountLocalData, () => {
			this.threadReplyImages.clear();
			this.branchReplyImages.clear();
			for (const images of this.#sentBranchReplyImages.values()) images.clear();
			this.#sentBranchReplyImages.clear();
		});
		$effect.pre(() => {
			const target = this.replyTarget;
			const previousTarget = this.#branchReplyImagesTarget;
			if ((target?.replyId ?? null) === (previousTarget?.replyId ?? null)) return;
			this.#branchReplyImagesTarget = target;
			untrack(() =>
				this.#switchBranchReplyImages(
					previousTarget?.parentReplyId ?? null,
					target?.parentReplyId ?? null
				)
			);
		});
	}

	setReplyTarget(reply: ReplyResponse): void {
		this.replyTarget = {
			replyId: reply.id,
			parentReplyId: reply.parentReplyId ?? reply.id,
			authorName: formatAuthorName(reply.author)
		};
	}

	clearReplyTarget(): void {
		this.replyTarget = null;
	}

	/** Focused during the tap, so a phone's keyboard opens. */
	focusReplyField(): void {
		this.dockedReplyComposer?.focus();
	}

	/**
	 * Images already sent stay with their branch, whose draft the bar shows again for any reply there:
	 * still uploading, they keep that draft from being sent twice; failed, they keep its Retry. Images
	 * not yet sent are dropped, so they never go with another reply.
	 */
	#switchBranchReplyImages(previousBranchId: string | null, nextBranchId: string | null): void {
		const current = this.branchReplyImages;
		const isCurrentKept = current.hasPendingSend && previousBranchId !== null;
		if (isCurrentKept) this.#sentBranchReplyImages.set(previousBranchId, current);
		else current.clear();
		// Sends that went through, or were cleared, have nothing left to return to.
		for (const [branchId, images] of this.#sentBranchReplyImages) {
			if (!images.hasPendingSend) this.#sentBranchReplyImages.delete(branchId);
		}
		const kept = nextBranchId === null ? undefined : this.#sentBranchReplyImages.get(nextBranchId);
		if (kept) {
			this.#sentBranchReplyImages.delete(nextBranchId!);
			this.branchReplyImages = kept;
		} else if (isCurrentKept) {
			this.branchReplyImages = new ComposerImageUploads();
		}
	}

	/**
	 * Queues the reply, then shows its pending card if the bar still shows that reply, keeping focus.
	 * Returns whether it did, so the bar knows the reader stayed on this reply.
	 */
	private sendReply(
		bodyMarkdown: string,
		images: ImageAttachment[],
		target: ReplyTarget | null
	): boolean {
		const submissionId = this.submissionQueue().submit(
			bodyMarkdown,
			images,
			target?.parentReplyId ?? null
		);
		// Answering someone ends with the send, unless another reply was chosen while it waited. A
		// thread-level reply leaves any open reply to someone, and its draft, in place.
		// Choosing Reply again on the same comment while it waited still counts as the same reply.
		const isTargetShown = (this.replyTarget?.replyId ?? null) === (target?.replyId ?? null);
		if (target !== null && isTargetShown) this.replyTarget = null;
		// A reader who moved on to another reply while this one waited keeps their place.
		if (isTargetShown) void this.#revealPendingReply(submissionId);
		return isTargetShown;
	}

	async #revealPendingReply(submissionId: string): Promise<void> {
		await tick();
		// Two frames on, once the reply bar has shrunk back to one line and the scroll padding with it.
		requestAnimationFrame(() =>
			requestAnimationFrame(() =>
				document
					.getElementById(`pending-reply-${submissionId}`)
					?.scrollIntoView({ block: 'nearest' })
			)
		);
	}
}

import { tick } from 'svelte';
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

/** The composer components a thread shows; each only needs to take focus. */
export interface FocusableComposer {
	focus(): void;
}

/**
 * The thread's reply composers: the desktop composers for the thread and for a branch, and the
 * phone's docked bar, which writes whichever of the two is open. Tracks the reply being answered,
 * shares each draft and its images between the composers writing it, and sends replies. Create it
 * while a component initializes, since it runs effects there.
 */
export class ThreadReplyComposers {
	replyTarget = $state<ReplyTarget | null>(null);

	// Shared by the phone bar and the desktop composer for the same target, so they show the same text.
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
	// Images are shared the same way, but follow the reply being answered rather than its branch,
	// so images chosen for one reply are never sent with another.
	readonly threadReplyImages = new ComposerImageUploads();
	readonly branchReplyImages = new ComposerImageUploads();

	dockedReplyComposer = $state<FocusableComposer | null>(null);
	threadReplyComposer = $state<FocusableComposer | null>(null);
	branchReplyComposer = $state<FocusableComposer | null>(null);

	#branchReplyImagesTargetId: string | null = null;

	constructor(
		private readonly postId: string,
		private readonly accountLocalData: AccountLocalData,
		private readonly submissionQueue: () => ReplySubmissionQueue
	) {
		// Another account never sends images this one chose.
		onAccountChange(accountLocalData, () => {
			this.threadReplyImages.clear();
			this.branchReplyImages.clear();
		});
		$effect.pre(() => {
			const replyId = this.replyTarget?.replyId ?? null;
			if (replyId === this.#branchReplyImagesTargetId) return;
			this.#branchReplyImagesTargetId = replyId;
			this.branchReplyImages.clear();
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

	/**
	 * Phones answer in the docked composer, focused during the tap so the keyboard opens. On desktop
	 * it is hidden, so focusing it does nothing, and the branch's composer takes focus once mounted.
	 */
	async focusReplyField(): Promise<void> {
		this.dockedReplyComposer?.focus();
		await tick();
		this.branchReplyComposer?.focus();
	}

	/** Queues the reply, then brings its pending card into view without moving focus. */
	async sendReply(
		bodyMarkdown: string,
		images: ImageAttachment[],
		parentReplyId: string | null
	): Promise<void> {
		const submissionId = this.submissionQueue().submit(bodyMarkdown, images, parentReplyId);
		// A thread-level reply leaves any open reply to someone, and its draft, in place.
		if (parentReplyId !== null) this.replyTarget = null;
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

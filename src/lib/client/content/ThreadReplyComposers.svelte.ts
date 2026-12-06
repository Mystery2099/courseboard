import { tick, untrack } from 'svelte';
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

	#branchReplyImagesTargetId: string | null = null;
	/** Images a reply to someone still waits on after the bar moved to another reply. */
	#detachedBranchReplyImages: ComposerImageUploads[] = [];

	constructor(
		private readonly postId: string,
		private readonly accountLocalData: AccountLocalData,
		private readonly submissionQueue: () => ReplySubmissionQueue
	) {
		// Another account never sends images this one chose.
		onAccountChange(accountLocalData, () => {
			this.threadReplyImages.clear();
			this.branchReplyImages.clear();
			for (const images of this.#detachedBranchReplyImages) images.clear();
			this.#detachedBranchReplyImages = [];
		});
		$effect.pre(() => {
			const replyId = this.replyTarget?.replyId ?? null;
			if (replyId === this.#branchReplyImagesTargetId) return;
			this.#branchReplyImagesTargetId = replyId;
			untrack(() => this.#startBranchReplyImages());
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

	/** A send still waiting on its uploads keeps them, and the newly answered reply starts with none. */
	#startBranchReplyImages(): void {
		if (!this.branchReplyImages.isSending) {
			this.branchReplyImages.clear();
			return;
		}
		this.#detachedBranchReplyImages.push(this.branchReplyImages);
		this.branchReplyImages = new ComposerImageUploads();
	}

	/** Queues the reply, then brings its pending card into view without moving focus. */
	private async sendReply(
		bodyMarkdown: string,
		images: ImageAttachment[],
		target: ReplyTarget | null
	): Promise<void> {
		const submissionId = this.submissionQueue().submit(
			bodyMarkdown,
			images,
			target?.parentReplyId ?? null
		);
		// Answering someone ends with the send, unless another reply was chosen while it waited. A
		// thread-level reply leaves any open reply to someone, and its draft, in place.
		if (target !== null && this.replyTarget === target) this.replyTarget = null;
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

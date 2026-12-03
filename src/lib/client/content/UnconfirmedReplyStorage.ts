import type { AccountLocalStorage } from '#lib/client/AccountLocalStorage.ts';
import { imageAttachmentsSchema, type ImageAttachment } from '#lib/contracts/ImageContract.ts';

/** A reply handed to the server that it hasn't confirmed storing yet. */
export interface UnconfirmedReply {
	submissionId: string;
	parentReplyId: string | null;
	bodyMarkdown: string;
	/** Already uploaded, so a reply sent again on the next visit keeps its images. */
	images: ImageAttachment[];
	/** Set when the server refused it, so it waits for Retry instead of being sent again. */
	refusalMessage: string | null;
	/** Set when the refusal was that its images expired, so it can be sent without them. */
	wereImagesUnavailable: boolean;
}

function parseUnconfirmedReply(value: unknown): UnconfirmedReply | null {
	if (typeof value !== 'object' || value === null) return null;
	const {
		submissionId,
		parentReplyId,
		bodyMarkdown,
		images,
		refusalMessage,
		wereImagesUnavailable
	} = value as Record<string, unknown>;
	if (typeof submissionId !== 'string' || typeof bodyMarkdown !== 'string') return null;
	if (parentReplyId !== null && typeof parentReplyId !== 'string') return null;
	// Replies kept before images existed have none.
	const parsedImages = imageAttachmentsSchema.safeParse(images ?? []);
	if (!parsedImages.success) return null;
	return {
		submissionId,
		parentReplyId,
		bodyMarkdown,
		images: parsedImages.data,
		refusalMessage: typeof refusalMessage === 'string' ? refusalMessage : null,
		wereImagesUnavailable: wereImagesUnavailable === true
	};
}

/**
 * Keeps a thread's unconfirmed replies with their submission ids, so a reply whose page was left
 * or closed can be sent again without being stored twice. Fixed to the account that sent them.
 */
export class UnconfirmedReplyStorage {
	constructor(
		private readonly storage: AccountLocalStorage,
		private readonly accountId: string | null,
		private readonly postId: string,
		private readonly resolveCurrentAccountId: () => string | null
	) {}

	get boundAccountId(): string | null {
		return this.accountId;
	}

	loadAll(): UnconfirmedReply[] {
		if (this.accountId === null) return [];
		return this.storage
			.readAll(this.accountId, this.keyPrefix())
			.map(parseUnconfirmedReply)
			.filter((reply) => reply !== null);
	}

	save(reply: UnconfirmedReply): void {
		const accountId = this.currentBoundAccountId();
		if (accountId === null) return;
		this.storage.write(accountId, this.keyPrefix() + reply.submissionId, {
			submissionId: reply.submissionId,
			parentReplyId: reply.parentReplyId,
			bodyMarkdown: reply.bodyMarkdown,
			images: reply.images,
			refusalMessage: reply.refusalMessage,
			wereImagesUnavailable: reply.wereImagesUnavailable
		});
	}

	/** Rewrites a reply still kept, but never brings back one that was discarded or confirmed. */
	update(reply: UnconfirmedReply): void {
		const accountId = this.currentBoundAccountId();
		if (accountId === null) return;
		const storedValue = this.storage.read(accountId, this.keyPrefix() + reply.submissionId);
		if (storedValue !== null && storedValue !== undefined) {
			this.save(reply);
		}
	}

	remove(submissionId: string): void {
		const accountId = this.currentBoundAccountId();
		if (accountId === null) return;
		this.storage.remove(accountId, this.keyPrefix() + submissionId);
	}

	/** Null after a sign-out or switch, when writing would recreate data that was just removed. */
	private currentBoundAccountId(): string | null {
		return this.accountId === this.resolveCurrentAccountId() ? this.accountId : null;
	}

	private keyPrefix(): string {
		return `unconfirmed-reply:${this.postId}:`;
	}
}

import type { Filter, ObjectId } from 'mongodb';
import type { PostKind, ReviewListOrder } from '#lib/contracts/PostContract.ts';
import type { ReviewData } from '#lib/contracts/ReviewContract.ts';
import type { AttachedImage } from '#lib/server/media/AttachedImage.ts';
import type { MentionedUser } from '#lib/server/mentions/MentionedUser.ts';

export const POSTS_COLLECTION_NAME = 'posts';

/** Matches posts that can still be read and changed. Older posts have no state and count as published. */
export const VISIBLE_POST_FILTER: Filter<PostDocument> = {
	state: { $nin: ['removed', 'deleted'] }
};

/**
 * Matches posts whose thread can still be opened: visible posts and the placeholders of deleted ones.
 * A removed post stays hidden after its author deletes it, so deleting can't bring its replies back.
 */
export const READABLE_POST_FILTER: Filter<PostDocument> = {
	state: { $ne: 'removed' },
	removedAt: { $exists: false }
};

/**
 * A question, discussion, or review in a course. Replies live in their own collection, because a
 * thread's replies are unbounded and paged; the post keeps only their count and the accepted one.
 */
export interface PostDocument {
	_id: ObjectId;
	courseId: ObjectId;
	kind: PostKind;
	authorId: ObjectId;
	title: string;
	bodyMarkdown: string;
	replyCount: number;
	/** Chosen by a question's author; always null on discussions and reviews. */
	acceptedReplyId: ObjectId | null;
	/** Null while replies are allowed. */
	lockedAt: Date | null;
	createdAt: Date;
	/** Advances on creation and new replies only, never on accepting or locking. */
	lastActivityAt: Date;
	/** Older questions and discussions have no state and are treated as published. */
	state?: 'published' | 'removed' | 'deleted';
	/**
	 * Set with `removedById` when a moderator or administrator removes the post. Kept when its author
	 * deletes it afterwards, so a deleted review that was removed still blocks a replacement.
	 */
	removedAt?: Date;
	removedById?: ObjectId;
	/** Set when the author deletes the post, which also empties its title and body. */
	deletedAt?: Date;
	reviewData?: ReviewData;
	editedAt?: Date;
	/** Questions and discussions only. Absent on older posts and when nobody is mentioned. */
	mentions?: MentionedUser[];
	/** Questions and discussions only. Absent when the post has no images. */
	images?: AttachedImage[];
}

/** An edit as stored, with the images it released for deletion once it commits. */
export interface StoredContentEdit {
	edit: ContentEdit;
	releasedImages: AttachedImage[];
}

/**
 * What an author's edit replaces on a question, discussion, or reply. Empty lists are stored as
 * absent fields, as on new content.
 */
export interface ContentEdit {
	bodyMarkdown: string;
	images: AttachedImage[];
	mentions: MentionedUser[];
	editedAt: Date;
}

export interface ContentAuthor {
	username: string;
	displayName: string;
}

export interface PostSummary extends Pick<
	PostDocument,
	| '_id'
	| 'courseId'
	| 'kind'
	| 'authorId'
	| 'title'
	| 'replyCount'
	| 'acceptedReplyId'
	| 'lockedAt'
	| 'createdAt'
	| 'lastActivityAt'
	| 'reviewData'
	| 'editedAt'
> {
	/** Null when the author deleted their account. */
	author: ContentAuthor | null;
}

export interface PostDetail
	extends PostSummary, Pick<PostDocument, 'mentions' | 'images' | 'state'> {
	bodyMarkdown: string;
}

/** The fields a post list projects: everything but the body and mentions. */
export const POST_SUMMARY_FIELDS = {
	courseId: 1,
	kind: 1,
	authorId: 1,
	title: 1,
	replyCount: 1,
	acceptedReplyId: 1,
	lockedAt: 1,
	createdAt: 1,
	lastActivityAt: 1,
	reviewData: 1,
	editedAt: 1,
	author: 1
} as const;

export type PostOrderField = 'lastActivityAt' | 'createdAt';

/** Where the previous page ended: the ordering date of its last post, with the id as tie-breaker. */
export interface PostPagePosition {
	orderedAt: Date;
	postId: ObjectId;
}

export interface PostPageCriteria {
	courseId: ObjectId;
	kinds: readonly PostKind[];
	orderedBy: PostOrderField;
	onlyWithoutReplies: boolean;
	after: PostPagePosition | null;
}

/** Where the previous page of reviews ended. `workload` is set only when ordered by workload. */
export interface ReviewPagePosition extends PostPagePosition {
	workload: number | null;
}

export interface ReviewPageCriteria {
	courseId: ObjectId;
	order: ReviewListOrder;
	/** Null lists every workload. */
	workload: number | null;
	/** Null lists both answers. */
	wouldTakeAgain: boolean | null;
	after: ReviewPagePosition | null;
}

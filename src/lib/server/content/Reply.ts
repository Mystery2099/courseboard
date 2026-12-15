import type { ObjectId } from 'mongodb';
import type { AttachedImage } from '#lib/server/media/AttachedImage.ts';
import type { MentionedUser } from '#lib/server/mentions/MentionedUser.ts';
import type { ContentAuthor } from './Post.ts';

export const REPLIES_COLLECTION_NAME = 'replies';

export interface ReplyDocument {
	_id: ObjectId;
	postId: ObjectId;
	/** A top-level reply of the same post, or null. Replies nest one level at most. */
	parentReplyId: ObjectId | null;
	authorId: ObjectId;
	bodyMarkdown: string;
	/** Chosen by the client and unique per author, so a retried submission is stored once. */
	submissionId: string;
	state?: 'deleted';
	deletedAt?: Date;
	/** Serializes reaction insertion with deletion without keeping counts on the reply. */
	lastReactionWriteId?: ObjectId;
	createdAt: Date;
	/** Set when the author last edited the reply. */
	editedAt?: Date;
	/** Absent on older replies and when nobody is mentioned. */
	mentions?: MentionedUser[];
	/** Absent when the reply has no images. */
	images?: AttachedImage[];
}

export interface ReplyWithAuthor extends Pick<
	ReplyDocument,
	| '_id'
	| 'authorId'
	| 'state'
	| 'postId'
	| 'parentReplyId'
	| 'bodyMarkdown'
	| 'createdAt'
	| 'editedAt'
	| 'mentions'
	| 'images'
> {
	/** Null when the author deleted their account. */
	author: ContentAuthor | null;
}

export type ReplyPlacement = Pick<ReplyDocument, 'postId' | 'parentReplyId'>;

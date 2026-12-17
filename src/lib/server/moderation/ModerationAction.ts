import type { ObjectId } from 'mongodb';
import type { ModerationActionKind, RemovalReason } from '#lib/contracts/ModerationContract.ts';
import type { PostDocument } from '#lib/server/content/Post.ts';

export const MODERATION_ACTIONS_COLLECTION_NAME = 'moderationActions';

/**
 * One moderation decision, written in the same transaction as the change it records. Entries are
 * never edited or deleted. Names and titles are joined when read, since posts and accounts are
 * never removed from the database and usernames can't change. A deleted account keeps its record
 * without a name. A post its author deleted keeps no title, so the log keeps no copy of deleted text.
 */
export interface ModerationActionDocument {
	_id: ObjectId;
	kind: ModerationActionKind;
	actorId: ObjectId;
	/** Null for member actions. */
	courseId: ObjectId | null;
	postId: ObjectId | null;
	memberId: ObjectId | null;
	reason: RemovalReason | null;
	note: string | null;
	createdAt: Date;
}

/** An action joined with the names and titles the log shows. */
export interface ModerationActionSummary extends Pick<
	ModerationActionDocument,
	'_id' | 'kind' | 'reason' | 'note' | 'createdAt'
> {
	/** Null when the account was deleted. */
	actor: { username: string; displayName: string } | null;
	course: { _id: ObjectId; code: string } | null;
	post: Pick<PostDocument, '_id' | 'kind' | 'title' | 'state' | 'removedAt'> | null;
	/** Null for post actions, and when the member's account was deleted. */
	member: { username: string; displayName: string } | null;
}

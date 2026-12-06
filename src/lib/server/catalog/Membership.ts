import type { ObjectId } from 'mongodb';

export const MEMBERSHIPS_COLLECTION_NAME = 'memberships';

/**
 * A user following a course for navigation. It is never evidence that the user took the
 * course and is independent of academic history.
 */
export interface MembershipDocument {
	_id: ObjectId;
	userId: ObjectId;
	courseId: ObjectId;
	followedAt: Date;
}

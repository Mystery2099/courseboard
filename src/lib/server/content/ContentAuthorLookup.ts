import type { Document } from 'mongodb';
import { USERS_COLLECTION_NAME } from '#lib/server/users/ApplicationUser.ts';

/**
 * Aggregation stages that replace `authorId` with an `author` of username and display name only,
 * so no other account field can reach a post or reply response. A deleted account has no username,
 * so its posts and replies get a null `author`, shown as "Deleted user".
 */
export class ContentAuthorLookup {
	static readonly STAGES: readonly Document[] = [
		{
			$lookup: {
				from: USERS_COLLECTION_NAME,
				localField: 'authorId',
				foreignField: '_id',
				as: 'author',
				pipeline: [
					{ $match: { username: { $type: 'string' } } },
					{ $project: { _id: 0, username: 1, displayName: 1 } }
				]
			}
		},
		{ $set: { author: { $ifNull: [{ $first: '$author' }, null] } } }
	];
}

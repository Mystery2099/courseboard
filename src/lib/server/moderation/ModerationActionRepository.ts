import type { ClientSession, Collection, Document, ObjectId } from 'mongodb';
import { COURSES_COLLECTION_NAME } from '#lib/server/catalog/Course.ts';
import { POSTS_COLLECTION_NAME } from '#lib/server/content/Post.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import {
	TimestampIdCursor,
	type TimestampIdPosition
} from '#lib/server/persistence/TimestampIdCursor.ts';
import { USERS_COLLECTION_NAME } from '#lib/server/users/ApplicationUser.ts';
import {
	MODERATION_ACTIONS_COLLECTION_NAME,
	type ModerationActionDocument,
	type ModerationActionSummary
} from './ModerationAction.ts';

export interface ModerationActionPageRequest {
	/** Null for every course's and member's actions. */
	courseIds: readonly ObjectId[] | null;
	/** Only the newest removal of each post that is still removed. */
	isStillRemovedOnly: boolean;
	after: TimestampIdPosition | null;
	limit: number;
}

export class ModerationActionRepository {
	/** The post's title, kind, and state now; `removedAt` tells whether this removal is its newest. */
	private static readonly POST_LOOKUP_STAGE: Document = {
		$lookup: {
			from: POSTS_COLLECTION_NAME,
			localField: 'postId',
			foreignField: '_id',
			as: 'post',
			pipeline: [{ $project: { kind: 1, title: 1, state: 1, removedAt: 1 } }]
		}
	};

	/**
	 * A removal is a post's newest when the post is still removed at the removal's own time, since
	 * the post's `removedAt` is written from the same action.
	 */
	private static readonly STILL_REMOVED_STAGE: Document = {
		$match: {
			$expr: {
				$let: {
					vars: { post: { $first: '$post' } },
					in: {
						$and: [
							{ $eq: ['$$post.state', 'removed'] },
							{ $eq: ['$$post.removedAt', '$createdAt'] }
						]
					}
				}
			}
		}
	};

	/** A deleted account has no username, so it joins as nothing and shows as "Deleted user". */
	private static readonly PUBLIC_NAME_PIPELINE: Document[] = [
		{ $match: { username: { $type: 'string' } } },
		{ $project: { _id: 0, username: 1, displayName: 1 } }
	];

	/** Joins public names and the course code after the post lookup; no bodies. */
	private static readonly SUMMARY_STAGES: readonly Document[] = [
		{
			$lookup: {
				from: USERS_COLLECTION_NAME,
				localField: 'actorId',
				foreignField: '_id',
				as: 'actor',
				pipeline: ModerationActionRepository.PUBLIC_NAME_PIPELINE
			}
		},
		{
			$lookup: {
				from: USERS_COLLECTION_NAME,
				localField: 'memberId',
				foreignField: '_id',
				as: 'member',
				pipeline: ModerationActionRepository.PUBLIC_NAME_PIPELINE
			}
		},
		{
			$lookup: {
				from: COURSES_COLLECTION_NAME,
				localField: 'courseId',
				foreignField: '_id',
				as: 'course',
				pipeline: [{ $project: { code: 1 } }]
			}
		},
		{
			$project: {
				kind: 1,
				reason: 1,
				note: 1,
				createdAt: 1,
				actor: { $ifNull: [{ $first: '$actor' }, null] },
				member: { $ifNull: [{ $first: '$member' }, null] },
				course: { $ifNull: [{ $first: '$course' }, null] },
				post: { $ifNull: [{ $first: '$post' }, null] }
			}
		}
	];

	private collection(): Collection<ModerationActionDocument> {
		return mongoClientProvider
			.getDatabase()
			.collection<ModerationActionDocument>(MODERATION_ACTIONS_COLLECTION_NAME);
	}

	async ensureIndexes(): Promise<void> {
		await this.collection().createIndex({ createdAt: -1, _id: -1 });
		// A course moderator's log, and the still-removed list.
		await this.collection().createIndex({ courseId: 1, createdAt: -1, _id: -1 });
		await this.collection().createIndex({ kind: 1, createdAt: -1, _id: -1 });
	}

	async insert(action: ModerationActionDocument, session: ClientSession): Promise<void> {
		await this.collection().insertOne(action, { session });
	}

	/** When the removal happened, which is the post's `removedAt` for as long as it is current. */
	/** With course ids, a removal in another course is not found. */
	async findRemovalTime(
		actionId: ObjectId,
		postId: ObjectId,
		courseIds: readonly ObjectId[] | null
	): Promise<Date | null> {
		const removal = await this.collection().findOne(
			{
				_id: actionId,
				kind: 'post-removed',
				postId,
				...(courseIds && { courseId: { $in: [...courseIds] } })
			},
			{ projection: { _id: 0, createdAt: 1 } }
		);
		return removal?.createdAt ?? null;
	}

	/** Newest first. The still-removed list joins posts before the limit, so it can filter on them. */
	async findSummaries({
		courseIds,
		isStillRemovedOnly,
		after,
		limit
	}: ModerationActionPageRequest): Promise<ModerationActionSummary[]> {
		const { POST_LOOKUP_STAGE, STILL_REMOVED_STAGE, SUMMARY_STAGES } = ModerationActionRepository;
		const pageStages: Document[] = isStillRemovedOnly
			? [POST_LOOKUP_STAGE, STILL_REMOVED_STAGE, { $limit: limit }]
			: [{ $limit: limit }, POST_LOOKUP_STAGE];
		return this.collection()
			.aggregate<ModerationActionSummary>([
				{
					$match: {
						...(courseIds && { courseId: { $in: [...courseIds] } }),
						...(isStillRemovedOnly && { kind: 'post-removed' }),
						...(after && TimestampIdCursor.olderThan('createdAt', after))
					}
				},
				{ $sort: { createdAt: -1, _id: -1 } },
				...pageStages,
				...SUMMARY_STAGES
			])
			.toArray();
	}
}

export const moderationActionRepository = new ModerationActionRepository();

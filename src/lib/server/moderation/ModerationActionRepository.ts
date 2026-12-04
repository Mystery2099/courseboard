import type { ClientSession, Collection, Document } from 'mongodb';
import { COURSES_COLLECTION_NAME } from '#lib/server/catalog/Course.ts';
import { POSTS_COLLECTION_NAME } from '#lib/server/content/Post.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { USERS_COLLECTION_NAME } from '#lib/server/users/ApplicationUser.ts';
import {
	MODERATION_ACTIONS_COLLECTION_NAME,
	type ModerationActionDocument,
	type ModerationActionSummary
} from './ModerationAction.ts';

export class ModerationActionRepository {
	/** A deleted account has no username, so it joins as nothing and shows as "Deleted user". */
	private static readonly PUBLIC_NAME_PIPELINE: Document[] = [
		{ $match: { username: { $type: 'string' } } },
		{ $project: { _id: 0, username: 1, displayName: 1 } }
	];

	/** Joins public names, the course code, and the post's title and current state; no bodies. */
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
			$lookup: {
				from: POSTS_COLLECTION_NAME,
				localField: 'postId',
				foreignField: '_id',
				as: 'post',
				pipeline: [{ $project: { kind: 1, title: 1, state: 1 } }]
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
	}

	async insert(action: ModerationActionDocument, session: ClientSession): Promise<void> {
		await this.collection().insertOne(action, { session });
	}

	/** Newest first. */
	async findSummaries(limit: number): Promise<ModerationActionSummary[]> {
		return this.collection()
			.aggregate<ModerationActionSummary>([
				{ $sort: { createdAt: -1, _id: -1 } },
				{ $limit: limit },
				...ModerationActionRepository.SUMMARY_STAGES
			])
			.toArray();
	}
}

export const moderationActionRepository = new ModerationActionRepository();

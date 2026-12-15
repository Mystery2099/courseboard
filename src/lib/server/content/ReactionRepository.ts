import type { ClientSession, Collection, ObjectId } from 'mongodb';
import type { ReactionEmoji } from '#lib/contracts/ReactionContract.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { REPLIES_COLLECTION_NAME, type ReplyDocument } from './Reply.ts';
import { MongoErrorClassifier } from '#lib/server/persistence/MongoErrorClassifier.ts';
import {
	REACTIONS_COLLECTION_NAME,
	type ReactionCount,
	type ReactionDocument,
	type ReactionTarget
} from './Reaction.ts';

export class ReactionRepository {
	private collection(): Collection<ReactionDocument> {
		return mongoClientProvider
			.getDatabase()
			.collection<ReactionDocument>(REACTIONS_COLLECTION_NAME);
	}

	async ensureIndexes(): Promise<void> {
		// One of each emoji per person on each target. The `postId` prefix also serves a thread's counts.
		await this.collection().createIndex(
			{ postId: 1, replyId: 1, emoji: 1, userId: 1 },
			{ unique: true }
		);
	}

	/** Returns false when the person had already reacted with this emoji. */
	async insert(reaction: ReactionDocument): Promise<boolean | null> {
		try {
			const replyId = reaction.replyId;
			if (replyId)
				return await mongoClientProvider.runInTransaction(async (session) => {
					// Both operations must write the same reply, or a concurrent delete could leave an orphan.
					const result = await mongoClientProvider
						.getDatabase()
						.collection<ReplyDocument>(REPLIES_COLLECTION_NAME)
						.updateOne(
							{ _id: replyId, postId: reaction.postId, state: { $ne: 'deleted' } },
							{ $set: { lastReactionWriteId: reaction._id } },
							{ session }
						);
					if (!result.matchedCount) return null;
					await this.collection().insertOne(reaction, { session });
					return true;
				});
			await this.collection().insertOne(reaction);
			return true;
		} catch (cause) {
			if (MongoErrorClassifier.isDuplicateKeyError(cause)) return false;
			throw cause;
		}
	}

	/** Returns false when there was no such reaction. */
	async delete(target: ReactionTarget, userId: ObjectId, emoji: ReactionEmoji): Promise<boolean> {
		const result = await this.collection().deleteOne({ ...target, userId, emoji });
		return result.deletedCount === 1;
	}

	async deleteForReply(postId: ObjectId, replyId: ObjectId, session: ClientSession): Promise<void> {
		await this.collection().deleteMany({ postId, replyId }, { session });
	}

	/** Unindexed by person, which is fine for a rare deletion over a small collection. */
	async deleteAllOf(userId: ObjectId, session: ClientSession): Promise<void> {
		await this.collection().deleteMany({ userId }, { session });
	}

	/** Per target and emoji in one thread, with whether `viewerId` is among the people counted. */
	async countForThread(postId: ObjectId, viewerId: ObjectId): Promise<ReactionCount[]> {
		return this.collection()
			.aggregate<ReactionCount>([
				{ $match: { postId } },
				// Projects only indexed fields so MongoDB can satisfy the aggregation from the compound index.
				{ $project: { _id: 0, replyId: 1, emoji: 1, userId: 1 } },
				{
					$group: {
						_id: { replyId: '$replyId', emoji: '$emoji' },
						count: { $sum: 1 },
						reactedByViewer: { $max: { $eq: ['$userId', viewerId] } }
					}
				},
				{
					$project: {
						_id: 0,
						replyId: '$_id.replyId',
						emoji: '$_id.emoji',
						count: 1,
						reactedByViewer: 1
					}
				}
			])
			.toArray();
	}
}

export const reactionRepository = new ReactionRepository();

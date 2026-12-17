import type { ClientSession, Collection, Filter, ObjectId } from 'mongodb';
import type { ContentEdit } from './Post.ts';
import { withoutAttachedImage } from '#lib/server/media/AttachedImage.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { ContentAuthorLookup } from './ContentAuthorLookup.ts';
import {
	REPLIES_COLLECTION_NAME,
	type ReplyDocument,
	type ReplyPlacement,
	type ReplyWithAuthor
} from './Reply.ts';

export class ReplyRepository {
	private static readonly REPLY_FIELDS = {
		authorId: 1,
		state: 1,
		postId: 1,
		parentReplyId: 1,
		bodyMarkdown: 1,
		createdAt: 1,
		editedAt: 1,
		mentions: 1,
		images: 1,
		author: 1
	} as const;

	private collection(): Collection<ReplyDocument> {
		return mongoClientProvider.getDatabase().collection<ReplyDocument>(REPLIES_COLLECTION_NAME);
	}

	async ensureIndexes(): Promise<void> {
		// A thread's replies in the order they were written; ObjectIds sort by creation time.
		await this.collection().createIndex({ postId: 1, _id: 1 });
		await this.collection().createIndex({ authorId: 1, submissionId: 1 }, { unique: true });
	}

	async insert(reply: ReplyDocument, session: ClientSession): Promise<void> {
		await this.collection().insertOne(reply, { session });
	}

	/** One page of a thread's replies, oldest first, starting after `afterReplyId`. */
	async findPage(
		postId: ObjectId,
		afterReplyId: ObjectId | null,
		limit: number
	): Promise<ReplyWithAuthor[]> {
		return this.findWithAuthor(
			afterReplyId ? { postId, _id: { $gt: afterReplyId } } : { postId },
			limit
		);
	}

	/** Matches on the post too, so a reply of another thread is never returned. */
	async findInPost(postId: ObjectId, replyId: ObjectId): Promise<ReplyWithAuthor | null> {
		const [reply] = await this.findWithAuthor({ _id: replyId, postId }, 1);
		return reply ?? null;
	}

	async findBySubmission(
		authorId: ObjectId,
		submissionId: string
	): Promise<ReplyWithAuthor | null> {
		const [reply] = await this.findWithAuthor({ authorId, submissionId }, 1);
		return reply ?? null;
	}

	async markDeleted(
		postId: ObjectId,
		replyId: ObjectId,
		authorId: ObjectId,
		session: ClientSession
	) {
		return this.collection().findOneAndUpdate(
			{ _id: replyId, postId, authorId, state: { $ne: 'deleted' } },
			{
				$set: { state: 'deleted', deletedAt: new Date(), bodyMarkdown: '' },
				$unset: { images: '', mentions: '', lastReactionWriteId: '' }
			},
			{ session, returnDocument: 'before', projection: { images: 1, mentions: 1 } }
		);
	}

	async wasDeletedBy(postId: ObjectId, replyId: ObjectId, authorId: ObjectId): Promise<boolean> {
		return (
			(await this.collection().countDocuments(
				{ _id: replyId, postId, authorId, state: 'deleted' },
				{ limit: 1 }
			)) === 1
		);
	}

	/** The author's own live reply in this post, as it stands inside an edit's transaction. */
	async findOwnedInPost(
		postId: ObjectId,
		replyId: ObjectId,
		authorId: ObjectId,
		session: ClientSession
	): Promise<Pick<ReplyDocument, 'images' | 'mentions'> | null> {
		return this.collection().findOne(
			{ _id: replyId, postId, authorId, state: { $ne: 'deleted' } },
			{ projection: { _id: 0, images: 1, mentions: 1 }, session }
		);
	}

	async updateOwnedInPost(
		postId: ObjectId,
		replyId: ObjectId,
		authorId: ObjectId,
		{ bodyMarkdown, images, mentions, editedAt }: ContentEdit,
		session: ClientSession
	): Promise<boolean> {
		const result = await this.collection().updateOne(
			{ _id: replyId, postId, authorId, state: { $ne: 'deleted' } },
			{
				$set: {
					bodyMarkdown,
					editedAt,
					...(images.length > 0 && { images }),
					...(mentions.length > 0 && { mentions })
				},
				$unset: {
					...(images.length === 0 && { images: '' }),
					...(mentions.length === 0 && { mentions: '' })
				}
			},
			{ session }
		);
		return result.matchedCount === 1;
	}

	async findPlacement(replyId: ObjectId, session?: ClientSession): Promise<ReplyPlacement | null> {
		return this.collection().findOne(
			{ _id: replyId, state: { $ne: 'deleted' } },
			{ session, projection: { _id: 0, postId: 1, parentReplyId: 1 } }
		);
	}

	private findWithAuthor(filter: Filter<ReplyDocument>, limit: number): Promise<ReplyWithAuthor[]> {
		return this.collection()
			.aggregate<ReplyWithAuthor>([
				{ $match: filter },
				{ $sort: { _id: 1 } },
				{ $limit: limit },
				...ContentAuthorLookup.STAGES,
				{ $project: ReplyRepository.REPLY_FIELDS }
			])
			.toArray();
	}

	/** Takes an image an administrator deleted out of the reply, in any state. */
	async removeImage(replyId: ObjectId, imageId: ObjectId, session: ClientSession): Promise<void> {
		await this.collection().updateOne({ _id: replyId }, withoutAttachedImage(imageId), { session });
	}
}

export const replyRepository = new ReplyRepository();

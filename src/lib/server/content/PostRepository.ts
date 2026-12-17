import type { ClientSession, Collection, Filter, ObjectId } from 'mongodb';
import { COURSES_COLLECTION_NAME } from '#lib/server/catalog/Course.ts';
import { MongoErrorClassifier } from '#lib/server/persistence/MongoErrorClassifier.ts';
import { withoutAttachedImage } from '#lib/server/media/AttachedImage.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { ContentAuthorLookup } from './ContentAuthorLookup.ts';
import {
	POSTS_COLLECTION_NAME,
	POST_SUMMARY_FIELDS,
	READABLE_POST_FILTER,
	VISIBLE_POST_FILTER,
	type PostDetail,
	type PostDocument,
	type PostPageCriteria,
	type ContentEdit,
	type PostSummary
} from './Post.ts';
import { THREAD_KINDS } from '#lib/contracts/PostContract.ts';

export interface PostSearchRow {
	_id: ObjectId;
	courseId: ObjectId;
	courseCode: string;
	kind: PostDocument['kind'];
	title: string;
	bodyMarkdown: string;
	lastActivityAt: Date;
	authorDisplayName: string | null;
}

export class PostRepository {
	private collection(): Collection<PostDocument> {
		return mongoClientProvider.getDatabase().collection<PostDocument>(POSTS_COLLECTION_NAME);
	}

	async ensureIndexes(): Promise<void> {
		// Serves the course overview, every kind ordered by activity, in one index range.
		await this.collection().createIndex({ courseId: 1, lastActivityAt: -1, _id: -1 });
		// Serves one kind's view ordered by activity.
		await this.collection().createIndex({ courseId: 1, kind: 1, lastActivityAt: -1, _id: -1 });
		// Newest and Unanswered order by creation; without this they sort every post of the kind.
		await this.collection().createIndex({ courseId: 1, kind: 1, createdAt: -1, _id: -1 });
		// The same two on `spaceId`, from before spaces were removed.
		for (const replacedIndexName of [
			'spaceId_1_kind_1_lastActivityAt_-1__id_-1',
			'spaceId_1_kind_1_createdAt_-1__id_-1'
		]) {
			await this.collection()
				.dropIndex(replacedIndexName)
				.catch((cause: unknown) => {
					if (!MongoErrorClassifier.isIndexNotFoundError(cause)) throw cause;
				});
		}
		await this.collection().createIndex(
			{ title: 'text', bodyMarkdown: 'text' },
			{ name: 'post_text', weights: { title: 3, bodyMarkdown: 1 } }
		);
	}

	/**
	 * Published posts matching `text`, most relevant first, limited to `courseIds` when given. Rows
	 * include the body so the service can cut a snippet; the course code is joined in.
	 */
	async searchPublished(
		text: string,
		courseIds: ObjectId[] | null,
		skip: number,
		limit: number
	): Promise<PostSearchRow[]> {
		return this.collection()
			.aggregate<PostSearchRow>([
				{
					$match: {
						$text: { $search: text },
						...VISIBLE_POST_FILTER,
						...(courseIds && { courseId: { $in: courseIds } })
					}
				},
				{ $sort: { score: { $meta: 'textScore' }, lastActivityAt: -1, _id: -1 } },
				{ $skip: skip },
				{ $limit: limit },
				...ContentAuthorLookup.STAGES,
				{
					$lookup: {
						from: COURSES_COLLECTION_NAME,
						localField: 'courseId',
						foreignField: '_id',
						as: 'course',
						pipeline: [{ $project: { _id: 0, code: 1 } }]
					}
				},
				{ $unwind: '$course' },
				{
					$project: {
						courseId: 1,
						kind: 1,
						title: 1,
						bodyMarkdown: 1,
						lastActivityAt: 1,
						authorDisplayName: { $ifNull: ['$author.displayName', null] },
						courseCode: '$course.code'
					}
				}
			])
			.toArray();
	}

	async insert(post: PostDocument, session?: ClientSession): Promise<void> {
		await this.collection().insertOne(post, { session });
	}

	/** One page of a course's posts, newest first by the chosen date, without their bodies. */
	async findPage(criteria: PostPageCriteria, limit: number): Promise<PostSummary[]> {
		const { orderedBy, after } = criteria;
		const filter: Filter<PostDocument> = {
			courseId: criteria.courseId,
			kind: { $in: [...criteria.kinds] },
			...VISIBLE_POST_FILTER,
			...(criteria.onlyWithoutReplies && { replyCount: 0 }),
			...(after && {
				$or: [
					{ [orderedBy]: { $lt: after.orderedAt } },
					{ [orderedBy]: after.orderedAt, _id: { $lt: after.postId } }
				]
			})
		};
		return this.collection()
			.aggregate<PostSummary>([
				{ $match: filter },
				{ $sort: { [orderedBy]: -1, _id: -1 } },
				{ $limit: limit },
				...ContentAuthorLookup.STAGES,
				{ $project: POST_SUMMARY_FIELDS }
			])
			.toArray();
	}

	async findById(postId: ObjectId): Promise<PostDetail | null> {
		return this.findDetail({ _id: postId, ...VISIBLE_POST_FILTER });
	}

	/** Also finds a deleted post, whose placeholder and replies stay readable. */
	async findReadableById(postId: ObjectId): Promise<PostDetail | null> {
		return this.findDetail({ _id: postId, ...READABLE_POST_FILTER });
	}

	private async findDetail(filter: Filter<PostDocument>): Promise<PostDetail | null> {
		const [post] = await this.collection()
			.aggregate<PostDetail>([
				{ $match: filter },
				...ContentAuthorLookup.STAGES,
				{
					$project: {
						...POST_SUMMARY_FIELDS,
						bodyMarkdown: 1,
						mentions: 1,
						images: 1,
						state: 1
					}
				}
			])
			.toArray();
		return post ?? null;
	}

	/** The kind and course of a published post, without its author or body. */
	async findKindAndCourse(
		postId: ObjectId
	): Promise<Pick<PostDocument, 'kind' | 'courseId'> | null> {
		return this.collection().findOne(
			{ _id: postId, ...VISIBLE_POST_FILTER },
			{ projection: { _id: 0, kind: 1, courseId: 1 } }
		);
	}

	/** The course of a visible post or a deleted one's placeholder, whose replies stay readable. */
	async findReadableCourse(postId: ObjectId): Promise<Pick<PostDocument, 'courseId'> | null> {
		return this.collection().findOne(
			{ _id: postId, ...READABLE_POST_FILTER },
			{ projection: { _id: 0, courseId: 1 } }
		);
	}

	/** True for a visible post and for the placeholder of a deleted one. */
	async isReadable(postId: ObjectId, session?: ClientSession): Promise<boolean> {
		return this.matchesOne({ _id: postId, ...READABLE_POST_FILTER }, session);
	}

	private async matchesOne(
		filter: Filter<PostDocument>,
		session?: ClientSession
	): Promise<boolean> {
		return (await this.collection().countDocuments(filter, { limit: 1, session })) === 1;
	}

	/**
	 * Counts a new reply and advances the thread's activity. Matches only an unlocked post, so a
	 * reply can't slip in while the thread is being locked. Returns false when nothing matched.
	 * `$max` keeps activity from moving backwards when concurrent replies commit out of order.
	 */
	async recordReply(postId: ObjectId, repliedAt: Date, session: ClientSession): Promise<boolean> {
		const result = await this.collection().updateOne(
			{ _id: postId, lockedAt: null, ...VISIBLE_POST_FILTER },
			{ $inc: { replyCount: 1 }, $max: { lastActivityAt: repliedAt } },
			{ session }
		);
		return result.matchedCount === 1;
	}

	async recordReplyDeletion(postId: ObjectId, replyId: ObjectId, session: ClientSession) {
		const post = await this.collection().findOneAndUpdate(
			{ _id: postId },
			[
				{
					$set: {
						replyCount: { $max: [0, { $subtract: ['$replyCount', 1] }] },
						acceptedReplyId: {
							$cond: [{ $eq: ['$acceptedReplyId', replyId] }, null, '$acceptedReplyId']
						}
					}
				}
			],
			{ session, projection: { courseId: 1, state: 1, removedAt: 1 } }
		);
		if (!post) throw new Error('Missing post.');
		return post;
	}

	/** Matches on the author and kind too, so only a question's author can change its answer. */
	async setAcceptedReply(
		postId: ObjectId,
		authorId: ObjectId,
		acceptedReplyId: ObjectId | null,
		session: ClientSession
	): Promise<boolean> {
		const result = await this.collection().updateOne(
			{ _id: postId, authorId, kind: 'question', ...VISIBLE_POST_FILTER },
			{ $set: { acceptedReplyId } },
			{ session }
		);
		return result.matchedCount === 1;
	}

	/** Hides the post from every reader, keeping it for review. Returns false when no visible post matched. */
	async markRemoved(
		postId: ObjectId,
		removedById: ObjectId,
		removedAt: Date,
		session: ClientSession
	): Promise<boolean> {
		const result = await this.collection().updateOne(
			{ _id: postId, ...VISIBLE_POST_FILTER },
			{ $set: { state: 'removed', removedAt, removedById } },
			{ session }
		);
		return result.matchedCount === 1;
	}

	/** Publishes a removed post again. Returns false when no removed post matched. */
	async markRestored(postId: ObjectId, session: ClientSession, removedAt?: Date): Promise<boolean> {
		const result = await this.collection().updateOne(
			{ _id: postId, state: 'removed', ...(removedAt && { removedAt }) },
			{ $set: { state: 'published' }, $unset: { removedAt: '', removedById: '' } },
			{ session }
		);
		return result.matchedCount === 1;
	}

	/** The author and state of a visible or removed post, which its author may still delete. */
	async findDeletableAuthor(
		postId: ObjectId
	): Promise<Pick<PostDocument, 'authorId' | 'state'> | null> {
		return this.collection().findOne(
			{ _id: postId, state: { $ne: 'deleted' } },
			{ projection: { _id: 0, authorId: 1, state: 1 } }
		);
	}

	/**
	 * Empties the post and leaves a placeholder. A removal's `removedAt` and `removedById` stay. Returns
	 * the post as it was, or null when the author has no visible or removed post with that id.
	 */
	async markDeleted(
		postId: ObjectId,
		authorId: ObjectId,
		deletedAt: Date,
		session: ClientSession
	): Promise<Pick<PostDocument, 'courseId' | 'state' | 'images'> | null> {
		return this.collection().findOneAndUpdate(
			{ _id: postId, authorId, state: { $ne: 'deleted' } },
			{
				$set: { state: 'deleted', deletedAt, title: '', bodyMarkdown: '' },
				$unset: { mentions: '', images: '', reviewData: '', editedAt: '' }
			},
			{
				projection: { _id: 0, courseId: 1, state: 1, images: 1 },
				returnDocument: 'before',
				session
			}
		);
	}

	/** The course of a removed post, which every other lookup treats as missing. */
	async findRemovedPostCourse(postId: ObjectId): Promise<Pick<PostDocument, 'courseId'> | null> {
		return this.collection().findOne(
			{ _id: postId, state: 'removed' },
			{ projection: { _id: 0, courseId: 1 } }
		);
	}

	/** The author's own visible question or discussion, as it stands inside an edit's transaction. */
	async findEditableThread(
		postId: ObjectId,
		authorId: ObjectId,
		session: ClientSession
	): Promise<Pick<PostDocument, 'images' | 'mentions'> | null> {
		return this.collection().findOne(
			{ _id: postId, authorId, kind: { $in: [...THREAD_KINDS] }, ...VISIBLE_POST_FILTER },
			{ projection: { _id: 0, images: 1, mentions: 1 }, session }
		);
	}

	/** Returns false when the post was removed or deleted since it was read. */
	async updateOwnedThread(
		postId: ObjectId,
		authorId: ObjectId,
		title: string,
		{ bodyMarkdown, images, mentions, editedAt }: ContentEdit,
		session: ClientSession
	): Promise<boolean> {
		const result = await this.collection().updateOne(
			{ _id: postId, authorId, kind: { $in: [...THREAD_KINDS] }, ...VISIBLE_POST_FILTER },
			{
				$set: {
					title,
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

	/** Returns the lock time the post had before this write, or null when no post matched. */
	async setLockedAt(
		postId: ObjectId,
		lockedAt: Date | null,
		session: ClientSession
	): Promise<Pick<PostDocument, 'lockedAt'> | null> {
		return this.collection().findOneAndUpdate(
			{ _id: postId, ...VISIBLE_POST_FILTER },
			{ $set: { lockedAt } },
			{ projection: { _id: 0, lockedAt: 1 }, returnDocument: 'before', session }
		);
	}

	/** Takes an image an administrator deleted out of the post, in any state. */
	async removeImage(postId: ObjectId, imageId: ObjectId, session: ClientSession): Promise<void> {
		await this.collection().updateOne({ _id: postId }, withoutAttachedImage(imageId), { session });
	}
}

export const postRepository = new PostRepository();

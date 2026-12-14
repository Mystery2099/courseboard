import type { ClientSession, Collection, ObjectId } from 'mongodb';
import {
	POSTS_COLLECTION_NAME,
	READABLE_POST_FILTER,
	VISIBLE_POST_FILTER
} from '#lib/server/content/Post.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import {
	IMAGES_COLLECTION_NAME,
	IMAGE_STORAGE_USAGE_COLLECTION_NAME,
	IMAGE_STORAGE_USAGE_ID,
	type ImageDocument,
	type ImagePlacement,
	type ImageStorageUsageDocument
} from './StoredImage.ts';

/** Image records and the counter of bytes they hold in R2. */
export class ImageRepository {
	private images(): Collection<ImageDocument> {
		return mongoClientProvider.getDatabase().collection<ImageDocument>(IMAGES_COLLECTION_NAME);
	}

	private usage(): Collection<ImageStorageUsageDocument> {
		return mongoClientProvider
			.getDatabase()
			.collection<ImageStorageUsageDocument>(IMAGE_STORAGE_USAGE_COLLECTION_NAME);
	}

	async ensureIndexes(): Promise<void> {
		// Finds abandoned uploads to sweep.
		await this.images().createIndex({ state: 1, createdAt: 1 });
		// Speeds up account deletion cleanup of unattached uploads.
		await this.images().createIndex({ uploaderId: 1, state: 1 });
		// The counter must exist before a reservation can match it.
		await this.usage().updateOne(
			{ _id: IMAGE_STORAGE_USAGE_ID },
			{ $setOnInsert: { usedBytes: 0 } },
			{ upsert: true }
		);
	}

	/** Records a new upload and counts its bytes, unless that would pass `limitBytes`. */
	async insertWithinLimit(
		image: ImageDocument,
		limitBytes: number,
		session: ClientSession
	): Promise<boolean> {
		const reserved = await this.usage().updateOne(
			{ _id: IMAGE_STORAGE_USAGE_ID, usedBytes: { $lte: limitBytes - image.byteSize } },
			{ $inc: { usedBytes: image.byteSize } },
			{ session }
		);
		if (reserved.modifiedCount !== 1) return false;
		await this.images().insertOne(image, { session });
		return true;
	}

	/** Returns false when the image is attached to a post, or already gone. */
	async claimForDeletion(imageId: ObjectId): Promise<boolean> {
		const result = await this.images().updateOne(
			{ _id: imageId, state: { $in: ['uploading', 'pending', 'deleting'] } },
			{ $set: { state: 'deleting' } }
		);
		return result.matchedCount === 1;
	}

	/**
	 * Deletes a claimed record and uncounts its bytes. Returns false when another request deleted it
	 * first.
	 */
	async delete(imageId: ObjectId, session: ClientSession): Promise<boolean> {
		const deleted = await this.images().findOneAndDelete(
			{ _id: imageId, state: 'deleting' },
			{ projection: { byteSize: 1 }, session }
		);
		if (!deleted) return false;
		await this.usage().updateOne(
			{ _id: IMAGE_STORAGE_USAGE_ID },
			{ $inc: { usedBytes: -deleted.byteSize } },
			{ session }
		);
		return true;
	}

	/** Claims attached images whose post was deleted, so they stop loading and can be deleted. */
	async releaseAttached(imageIds: readonly ObjectId[], session: ClientSession): Promise<void> {
		await this.images().updateMany(
			{ _id: { $in: [...imageIds] }, state: 'attached' },
			{ $set: { state: 'deleting' } },
			{ session }
		);
	}

	/**
	 * Claims a deleted account's stored uploads that no post or reply holds. One still uploading is left
	 * for the sweep, so its bytes can't land after their record is gone.
	 */
	async claimUnattachedOf(uploaderId: ObjectId, session: ClientSession): Promise<void> {
		await this.images().updateMany(
			{ uploaderId, state: 'pending' },
			{ $set: { state: 'deleting' } },
			{ session }
		);
	}

	async findDeletingOf(uploaderId: ObjectId): Promise<ImageDocument[]> {
		return this.images().find({ uploaderId, state: 'deleting' }).toArray();
	}

	async findDeleting(imageIds: readonly ObjectId[]): Promise<ImageDocument[]> {
		return this.images()
			.find({ _id: { $in: [...imageIds] }, state: 'deleting' })
			.toArray();
	}

	async markPending(imageId: ObjectId): Promise<void> {
		await this.images().updateOne(
			{ _id: imageId, state: 'uploading' },
			{ $set: { state: 'pending' } }
		);
	}

	/**
	 * Attaches one of the uploader's waiting images to a post or reply. Returns null when the image
	 * doesn't exist, belongs to someone else, or is already attached.
	 */
	async attach(
		imageId: ObjectId,
		uploaderId: ObjectId,
		{ postId, replyId }: ImagePlacement,
		session: ClientSession
	): Promise<ImageDocument | null> {
		return this.images().findOneAndUpdate(
			{ _id: imageId, uploaderId, state: 'pending', postId: null },
			{ $set: { state: 'attached', postId, ...(replyId && { replyId }) } },
			{ returnDocument: 'after', session }
		);
	}

	/**
	 * Resolves an attached image's object key only when its post can still be read, in one database
	 * round-trip: a deleted post's own images stop loading while its replies' images stay readable.
	 */
	async findReadableObjectKey(imageId: ObjectId): Promise<string | null> {
		const [row] = await this.images()
			.aggregate<{ objectKey: string }>([
				{ $match: { _id: imageId, state: 'attached', postId: { $ne: null } } },
				{
					$lookup: {
						from: POSTS_COLLECTION_NAME,
						let: {
							targetPostId: '$postId',
							isReplyImage: { $ne: [{ $ifNull: ['$replyId', null] }, null] }
						},
						pipeline: [
							{
								$match: {
									$expr: { $eq: ['$_id', '$$targetPostId'] },
									$or: [
										{ $and: [{ $expr: { $eq: ['$$isReplyImage', true] } }, READABLE_POST_FILTER] },
										{ $and: [{ $expr: { $eq: ['$$isReplyImage', false] } }, VISIBLE_POST_FILTER] }
									]
								}
							},
							{ $project: { _id: 1 } }
						],
						as: 'post'
					}
				},
				{ $match: { 'post.0': { $exists: true } } },
				{ $project: { _id: 0, objectKey: 1 } }
			])
			.toArray();
		return row?.objectKey ?? null;
	}

	/** Images that never reached a post, oldest first. */
	async findAbandoned(createdBefore: Date, limit: number): Promise<ImageDocument[]> {
		return this.images()
			.find({
				state: { $in: ['uploading', 'pending', 'deleting'] },
				createdAt: { $lt: createdBefore }
			})
			.sort({ createdAt: 1 })
			.limit(limit)
			.toArray();
	}
}

export const imageRepository = new ImageRepository();

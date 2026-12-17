import type { ObjectId } from 'mongodb';
import type { PostDocument } from '#lib/server/content/Post.ts';

export const IMAGES_COLLECTION_NAME = 'images';
export const IMAGE_STORAGE_USAGE_COLLECTION_NAME = 'imageStorageUsage';
/** The one counter document in `imageStorageUsage`. */
export const IMAGE_STORAGE_USAGE_ID = 'r2';

/**
 * `uploading`: the bytes may not have reached R2 yet. `pending`: stored and waiting for its post or
 * reply. `attached`: part of a published post or reply. `deleting`: claimed for deletion, so it
 * can't be attached. Images that never reach `attached` are swept.
 */
export type ImageState = 'uploading' | 'pending' | 'attached' | 'deleting';

/**
 * The record of one uploaded image. The bytes live in Cloudflare R2 under `objectKey`; access checks
 * and quota accounting use only this record.
 */
export interface ImageDocument {
	_id: ObjectId;
	uploaderId: ObjectId;
	/** Null until the image is attached. A reply's image holds the reply's post here too. */
	postId: ObjectId | null;
	/** Set when the image is attached to a reply rather than to the post itself. */
	replyId?: ObjectId;
	state: ImageState;
	objectKey: string;
	byteSize: number;
	width: number;
	height: number;
	createdAt: Date;
}

/** Where an image is attached: a post, or one of its replies. */
export interface ImagePlacement {
	postId: ObjectId;
	replyId: ObjectId | null;
}

/**
 * Bytes stored in R2. It changes in the same transaction as the image records, so it always equals
 * the sum of their sizes.
 */
export interface ImageStorageUsageDocument {
	_id: typeof IMAGE_STORAGE_USAGE_ID;
	usedBytes: number;
}

/** An image joined with its uploader's public names and, when attached, its post and course. */
export interface StoredImageSummary extends Pick<
	ImageDocument,
	'_id' | 'state' | 'byteSize' | 'width' | 'height' | 'replyId' | 'createdAt'
> {
	/** Null when the account was deleted. */
	uploader: { username: string; displayName: string } | null;
	/** Null unless attached. `altText` is how its post or reply describes it. */
	post:
		| (Pick<PostDocument, '_id' | 'courseId' | 'kind' | 'title' | 'state'> & {
				courseCode: string;
				altText: string;
		  })
		| null;
}

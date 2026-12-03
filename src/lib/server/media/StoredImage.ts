import type { ObjectId } from 'mongodb';

export const IMAGES_COLLECTION_NAME = 'images';
export const IMAGE_STORAGE_USAGE_COLLECTION_NAME = 'imageStorageUsage';
/** The one counter document in `imageStorageUsage`. */
export const IMAGE_STORAGE_USAGE_ID = 'r2';

/**
 * `uploading`: the bytes may not have reached R2 yet. `pending`: stored and waiting for its post.
 * `attached`: part of a published post. `deleting`: claimed for deletion, so it can't be attached.
 * Images that never reach `attached` are swept.
 */
export type ImageState = 'uploading' | 'pending' | 'attached' | 'deleting';

/**
 * The record of one uploaded image. The bytes live in Cloudflare R2 under `objectKey`; access checks
 * and quota accounting use only this record.
 */
export interface ImageDocument {
	_id: ObjectId;
	uploaderId: ObjectId;
	/** Null until the image is attached to the post it was uploaded for. */
	postId: ObjectId | null;
	state: ImageState;
	objectKey: string;
	byteSize: number;
	width: number;
	height: number;
	createdAt: Date;
}

/**
 * Bytes stored in R2. It changes in the same transaction as the image records, so it always equals
 * the sum of their sizes.
 */
export interface ImageStorageUsageDocument {
	_id: typeof IMAGE_STORAGE_USAGE_ID;
	usedBytes: number;
}

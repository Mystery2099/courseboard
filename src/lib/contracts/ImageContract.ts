import { z } from 'zod';
import { MULTILINE_TEXT_PATTERN, objectIdSchema } from './ApiContract.ts';
import type { ValidationErrorCode } from './ErrorContract.ts';
import type { PostKind } from './PostContract.ts';
import { ApiEndpoint } from './ApiEndpoint.ts';

/** Questions, discussions, and replies each take up to this many images; reviews take none. */
export const IMAGE_ATTACHMENT_LIMIT = 2;
/** The largest file the browser may send. The server re-encodes it to something much smaller. */
export const IMAGE_UPLOAD_MAX_BYTES = 8 * 1024 * 1024;
/** The largest image the server keeps after re-encoding. */
export const STORED_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const STORED_IMAGE_MIME_TYPE = 'image/webp';
export const ACCEPTED_IMAGE_TYPES = 'image/jpeg,image/png,image/webp';
export const IMAGE_ALT_TEXT_MAX_LENGTH = 300;

export const imageIdSchema = objectIdSchema;

export const imageAltTextSchema = z
	.string()
	.trim()
	.min(1, 'alt-text-required' satisfies ValidationErrorCode)
	.max(IMAGE_ALT_TEXT_MAX_LENGTH, 'text-too-long' satisfies ValidationErrorCode)
	.regex(MULTILINE_TEXT_PATTERN, 'control-characters' satisfies ValidationErrorCode);

export const imageAttachmentSchema = z.object({
	imageId: imageIdSchema,
	altText: imageAltTextSchema
});

/** The images uploaded for a new post or reply, in display order. */
export const imageAttachmentsSchema = z
	.array(imageAttachmentSchema)
	.max(IMAGE_ATTACHMENT_LIMIT)
	.refine((images) => new Set(images.map(({ imageId }) => imageId)).size === images.length)
	.default([]);

export type ImageAttachment = z.infer<typeof imageAttachmentSchema>;

export interface ImageUploadResponse {
	id: string;
	width: number;
	height: number;
}

export interface AttachedImageResponse {
	id: string;
	altText: string;
	width: number;
	height: number;
}

/**
 * `uploading`: the bytes may not have reached storage yet. `pending`: stored and waiting for its post
 * or reply. `attached`: part of a post or reply. `deleting`: claimed for deletion.
 */
export type StoredImageState = 'uploading' | 'pending' | 'attached' | 'deleting';

/** `unattached` lists only images that no post or reply holds. */
export const STORED_IMAGE_FILTERS = ['all', 'unattached'] as const;
export type StoredImageFilter = (typeof STORED_IMAGE_FILTERS)[number];

export const storedImageListQuerySchema = z.object({
	filter: z.enum(STORED_IMAGE_FILTERS).default('all'),
	/** The `nextCursor` of the previous page: the last image's id. */
	after: imageIdSchema.optional()
});
export type StoredImageListQuery = z.output<typeof storedImageListQuerySchema>;

/**
 * Where the administrator saw the image when confirming. A deletion is refused when that changed,
 * such as an upload published while the confirmation was open.
 */
export const storedImageDeletionQuerySchema = z.object({
	seenAs: z.enum(['attached', 'unattached'])
});
export type StoredImageDeletionQuery = z.output<typeof storedImageDeletionQuerySchema>;

/** One stored image as administrators see it; never its bytes. */
export interface StoredImageResponse {
	id: string;
	state: StoredImageState;
	byteSize: number;
	width: number;
	height: number;
	/** Null when the account was deleted. */
	uploader: { username: string; displayName: string } | null;
	/** Null unless attached. A deleted post's title is empty. */
	attachedTo: {
		courseId: string;
		courseCode: string;
		postId: string;
		postKind: PostKind;
		postTitle: string;
		postState: 'published' | 'removed' | 'deleted';
		/** Null when the image belongs to the post itself. */
		replyId: string | null;
		/** How the post or reply describes the image, which tells apart images attached together. */
		altText: string;
	} | null;
	createdAt: string;
}

export interface StoredImageListResponse {
	/** Bytes counted toward the app-wide quota, including images still uploading. */
	usedBytes: number;
	limitBytes: number;
	/** Newest first. */
	images: StoredImageResponse[];
	/** Pass as `after` to load the next page; null on the last page. */
	nextCursor: string | null;
}

export const imageEndpoints = {
	/** One image, sent as the raw request body, for a post or reply not yet published. */
	uploadImage: ApiEndpoint.post('/api/images').withFileBody().creating<ImageUploadResponse>(),
	/** The image's WebP bytes. Access is checked on every request; browsers may keep a copy but must revalidate it. */
	getImage: ApiEndpoint.get('/api/images/[imageId]').returningFile(),
	/** Storage usage and one page of stored images. Administrators only. */
	listStoredImages: ApiEndpoint.get('/api/admin/images')
		.withQuery(storedImageListQuerySchema)
		.returning<StoredImageListResponse>(),
	/**
	 * Deletes a stored image and frees its quota, taking it out of its post or reply. Refused while
	 * the image is still uploading, or when it was attached or published since `seenAs`.
	 * Administrators only.
	 */
	deleteStoredImage: ApiEndpoint.delete('/api/admin/images/[imageId]').withQuery(
		storedImageDeletionQuerySchema
	)
};

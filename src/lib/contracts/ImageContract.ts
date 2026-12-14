import { z } from 'zod';
import { MULTILINE_TEXT_PATTERN, objectIdSchema } from './ApiContract.ts';
import type { ValidationErrorCode } from './ErrorContract.ts';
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

export const imageEndpoints = {
	/** One image, sent as the raw request body, for a post or reply not yet published. */
	uploadImage: ApiEndpoint.post('/api/images').withFileBody().creating<ImageUploadResponse>(),
	/** The image's WebP bytes. Access is checked on every request; browsers may keep a copy but must revalidate it. */
	getImage: ApiEndpoint.get('/api/images/[imageId]').returningFile()
};

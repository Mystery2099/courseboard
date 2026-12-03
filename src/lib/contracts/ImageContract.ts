import { z } from 'zod';
import { MULTILINE_TEXT_PATTERN, objectIdSchema } from './ApiContract.ts';
import type { ValidationErrorCode } from './ErrorContract.ts';

/** Questions and discussions take up to this many images; replies and reviews take none. */
export const POST_IMAGE_LIMIT = 2;
/** The largest file the browser may send. The server re-encodes it to something much smaller. */
export const IMAGE_UPLOAD_MAX_BYTES = 8 * 1024 * 1024;
/** The largest image the server keeps after re-encoding. */
export const STORED_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const STORED_IMAGE_MIME_TYPE = 'image/webp';
export const ACCEPTED_IMAGE_TYPES = 'image/jpeg,image/png,image/webp';
export const IMAGE_ALT_TEXT_MAX_LENGTH = 300;

/** The multipart field an upload's file travels in. */
export const IMAGE_UPLOAD_FIELD_NAME = 'image';

export const imageIdSchema = objectIdSchema;

export const postImageAttachmentSchema = z.object({
	imageId: imageIdSchema,
	altText: z
		.string()
		.trim()
		.min(1, 'alt-text-required' satisfies ValidationErrorCode)
		.max(IMAGE_ALT_TEXT_MAX_LENGTH, 'text-too-long' satisfies ValidationErrorCode)
		.regex(MULTILINE_TEXT_PATTERN, 'control-characters' satisfies ValidationErrorCode)
});

export type PostImageAttachment = z.infer<typeof postImageAttachmentSchema>;

export interface ImageUploadResponse {
	id: string;
	width: number;
	height: number;
}

export interface PostImageResponse {
	id: string;
	altText: string;
	width: number;
	height: number;
}

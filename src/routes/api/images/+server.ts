import { json } from '@sveltejs/kit';
import { IMAGE_UPLOAD_MAX_BYTES } from '#lib/contracts/ImageContract.ts';
import {
	apiError,
	apiResponse,
	requireApiIdentity,
	requireSameOriginWrite
} from '#lib/server/http/ApiResponse.ts';
import { BoundedRequestBody } from '#lib/server/http/BoundedRequestBody.ts';
import { imageService, type ImageUploadResult } from '#lib/server/media/ImageService.ts';
import type { RequestHandler } from './$types';

/** Uploads one image, sent as the raw request body, for a post or reply not yet published. */
export const POST: RequestHandler = ({ locals, request }) =>
	apiResponse(async () => {
		requireApiIdentity(locals);
		requireSameOriginWrite(request);
		const result = await imageService.uploadImage(
			() => BoundedRequestBody.read(request, IMAGE_UPLOAD_MAX_BYTES),
			locals.currentUser
		);
		return toResponse(result);
	});

function toResponse(result: ImageUploadResult): Response {
	switch (result.kind) {
		case 'uploaded':
			return json(result.image, { status: 201 });
		case 'uploads-disabled':
			return apiError(503, 'image-uploads-disabled', 'Image uploads are turned off.');
		case 'busy':
			return apiError(
				503,
				'image-uploads-busy',
				'Several images are uploading right now. Try again in a moment.'
			);
		case 'rate-limited':
			return apiError(429, 'too-many-uploads', 'Too many uploads. Try again later.');
		case 'unsupported-type':
			return apiError(415, 'image-type-unsupported', 'Upload a JPEG, PNG, or WebP image.');
		case 'too-large':
			return apiError(413, 'image-too-large', 'This image is too large.');
		case 'unreadable':
			return apiError(422, 'image-unreadable', 'This image could not be read.');
		case 'storage-full':
			return apiError(507, 'image-storage-full', 'Image storage is full.');
	}
}

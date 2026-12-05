import { IMAGE_UPLOAD_MAX_BYTES, imageEndpoints } from '#lib/contracts/ImageContract.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { BoundedRequestBody } from '#lib/server/http/BoundedRequestBody.ts';
import { imageService } from '#lib/server/media/ImageService.ts';

export const { POST } = ApiRoute.serve(
	imageEndpoints.uploadImage,
	'signed-in',
	async ({ actor, body }) => {
		const result = await imageService.uploadImage(
			() => BoundedRequestBody.read(body, IMAGE_UPLOAD_MAX_BYTES),
			actor
		);
		switch (result.kind) {
			case 'uploaded':
				return result.image;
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
);

import { imageEndpoints, STORED_IMAGE_MIME_TYPE } from '#lib/contracts/ImageContract.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { imageService } from '#lib/server/media/ImageService.ts';

function matchesIfNoneMatch(header: string | null, etag: string): boolean {
	if (!header) return false;
	return header
		.split(',')
		.map((token) => token.trim())
		.some((token) => token === '*' || token === etag || token === `W/${etag}`);
}

/**
 * Streams the bytes instead of buffering them, so the handler returns its own response.
 * Stored images are immutable by ID, so browsers may cache them privately with mandatory
 * revalidation (`private, no-cache`): every request still checks session admission and post
 * readability, while unchanged images answer 304 without reading R2.
 */
export const { GET } = ApiRoute.serve(
	imageEndpoints.getImage,
	'admitted',
	async ({ actor, params, request }) => {
		const objectKey = await imageService.resolveReadableObjectKey(params.imageId, actor);
		if (!objectKey) return apiError(404, 'image-not-found', 'This image does not exist.');

		const etag = `"img-${params.imageId}"`;
		const revalidationHeaders = {
			'cache-control': 'private, no-cache',
			etag,
			vary: 'Cookie'
		};
		if (matchesIfNoneMatch(request.headers.get('if-none-match'), etag)) {
			return new Response(null, { status: 304, headers: revalidationHeaders });
		}

		const content = await imageService.openObject(objectKey);
		if (!content) return apiError(404, 'image-not-found', 'This image does not exist.');
		return new Response(content, {
			headers: { ...revalidationHeaders, 'content-type': STORED_IMAGE_MIME_TYPE }
		});
	}
);

import { imageEndpoints, STORED_IMAGE_MIME_TYPE } from '#lib/contracts/ImageContract.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { imageService } from '#lib/server/media/ImageService.ts';

/** Streams the bytes instead of buffering them, so the handler returns its own response. */
export const { GET } = ApiRoute.serve(
	imageEndpoints.getImage,
	'admitted',
	async ({ actor, params }) => {
		const content = await imageService.openImage(params.imageId, actor);
		if (!content) return apiError(404, 'image-not-found', 'This image does not exist.');
		return new Response(content, { headers: { 'content-type': STORED_IMAGE_MIME_TYPE } });
	}
);

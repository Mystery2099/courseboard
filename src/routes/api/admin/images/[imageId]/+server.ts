import { imageEndpoints } from '#lib/contracts/ImageContract.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { imageAdministrationService } from '#lib/server/media/ImageAdministrationService.ts';

export const { DELETE } = ApiRoute.serve(
	imageEndpoints.deleteStoredImage,
	'administrator',
	async ({ actor, params, query }) => {
		switch (await imageAdministrationService.deleteStoredImage(params.imageId, query, actor)) {
			case 'deleted':
				return;
			case 'not-found':
				return apiError(404, 'image-not-found', 'This image does not exist.');
			case 'still-uploading':
				return apiError(409, 'image-still-uploading', 'This image is still uploading.');
			case 'changed':
				return apiError(
					409,
					'image-changed',
					'This image was attached or moved since it was seen.'
				);
			case 'storage-unavailable':
				return apiError(503, 'unavailable', 'Image storage is not configured.');
			case 'deletion-failed':
				return apiError(
					503,
					'image-deletion-pending',
					'The image is no longer in any post, but its file could not be deleted yet. Cleanup will retry.'
				);
		}
	}
);

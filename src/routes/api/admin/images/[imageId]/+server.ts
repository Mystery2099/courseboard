import { imageEndpoints } from '#lib/contracts/ImageContract.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { imageAdministrationService } from '#lib/server/media/ImageAdministrationService.ts';

export const { DELETE } = ApiRoute.serve(
	imageEndpoints.deleteStoredImage,
	'administrator',
	async ({ actor, params }) => {
		switch (await imageAdministrationService.deleteStoredImage(params.imageId, actor)) {
			case 'deleted':
				return;
			case 'not-found':
				return apiError(404, 'image-not-found', 'This image does not exist.');
			case 'still-uploading':
				return apiError(409, 'image-still-uploading', 'This image is still uploading.');
			case 'storage-unavailable':
				return apiError(503, 'unavailable', 'Image storage is not configured.');
			case 'deletion-failed':
				return apiError(
					503,
					'unavailable',
					'The image was taken out of its post, but its file could not be deleted yet.'
				);
		}
	}
);

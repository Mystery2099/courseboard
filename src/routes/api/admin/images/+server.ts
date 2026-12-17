import { imageEndpoints } from '#lib/contracts/ImageContract.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { imageAdministrationService } from '#lib/server/media/ImageAdministrationService.ts';

export const { GET } = ApiRoute.serve(
	imageEndpoints.listStoredImages,
	'administrator',
	({ actor, query }) => imageAdministrationService.listStoredImages(query, actor)
);

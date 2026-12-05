import { courseCatalogEndpoints } from '#lib/contracts/CourseCatalogContract.ts';
import { courseCatalogService } from '#lib/server/catalog/CourseCatalogService.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { GET } = ApiRoute.serve(
	courseCatalogEndpoints.browseCourses,
	'admitted',
	async ({ actor, query }) =>
		(await courseCatalogService.browseCourses(query, actor)) ??
		apiError(404, 'institution-not-found', 'This institution does not exist.')
);

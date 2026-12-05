import { courseCatalogEndpoints } from '#lib/contracts/CourseCatalogContract.ts';
import { courseCatalogService } from '#lib/server/catalog/CourseCatalogService.ts';
import { courseNotFound } from '#lib/server/http/ApiErrors.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { GET } = ApiRoute.serve(
	courseCatalogEndpoints.getCourse,
	'signed-in',
	async ({ actor, params }) =>
		(await courseCatalogService.getCourse(params.courseId, actor)) ?? courseNotFound()
);

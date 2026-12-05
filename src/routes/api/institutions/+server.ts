import { courseCatalogEndpoints } from '#lib/contracts/CourseCatalogContract.ts';
import { courseCatalogService } from '#lib/server/catalog/CourseCatalogService.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { GET } = ApiRoute.serve(
	courseCatalogEndpoints.listInstitutions,
	'signed-in',
	({ actor }) => courseCatalogService.listInstitutions(actor)
);

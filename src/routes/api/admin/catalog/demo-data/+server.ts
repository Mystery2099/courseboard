import { courseCatalogEndpoints } from '#lib/contracts/CourseCatalogContract.ts';
import { demoCatalogLoader } from '#lib/server/catalog/DemoCatalogLoader.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { POST } = ApiRoute.serve(
	courseCatalogEndpoints.loadDemoCatalog,
	'administrator',
	({ actor }) => demoCatalogLoader.loadDemoCatalog(actor)
);

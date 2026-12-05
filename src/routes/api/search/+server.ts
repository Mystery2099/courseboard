import { searchEndpoints } from '#lib/contracts/SearchContract.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { searchService } from '#lib/server/search/SearchService.ts';

export const { GET } = ApiRoute.serve(searchEndpoints.search, 'admitted', ({ actor, query }) =>
	searchService.search(query, actor)
);

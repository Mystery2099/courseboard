import { searchEndpoints } from '#lib/contracts/SearchContract.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { courseSuggestionService } from '#lib/server/search/CourseSuggestionService.ts';

export const { GET } = ApiRoute.serve(
	searchEndpoints.suggestCourses,
	'admitted',
	({ actor, query }) => courseSuggestionService.suggestCourses(query, actor)
);

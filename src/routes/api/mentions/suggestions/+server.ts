import { mentionEndpoints } from '#lib/contracts/MentionContract.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { mentionSuggestionService } from '#lib/server/mentions/MentionSuggestionService.ts';

export const { GET } = ApiRoute.serve(
	mentionEndpoints.suggestPeople,
	'admitted',
	({ actor, query }) => mentionSuggestionService.suggestPeople(query, actor)
);

import { mentionEndpoints } from '#lib/contracts/MentionContract.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { mentionService } from '#lib/server/mentions/MentionService.ts';

export const { GET } = ApiRoute.serve(
	mentionEndpoints.listMentions,
	'onboarded',
	({ actor, query }) => mentionService.listMentions(query, actor)
);

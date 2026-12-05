import { reactionEndpoints } from '#lib/contracts/ReactionContract.ts';
import { reactionService } from '#lib/server/content/ReactionService.ts';
import { postNotFound } from '#lib/server/http/ApiErrors.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { reactionsNotAllowed } from '../../ReactionRouteResponses.ts';

export const { GET } = ApiRoute.serve(
	reactionEndpoints.listThreadReactions,
	'admitted',
	async ({ actor, params }) => {
		const result = await reactionService.listThreadReactions(params.postId, actor);
		switch (result.kind) {
			case 'found':
				return result.reactions;
			case 'post-not-found':
				return postNotFound();
			case 'reactions-not-allowed':
				return reactionsNotAllowed();
		}
	}
);

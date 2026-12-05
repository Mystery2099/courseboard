import { reactionEndpoints } from '#lib/contracts/ReactionContract.ts';
import { reactionService } from '#lib/server/content/ReactionService.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { toReactionChangeRefusal } from '../../../ReactionRouteResponses.ts';

export const { PUT } = ApiRoute.serve(
	reactionEndpoints.addPostReaction,
	'admitted',
	async ({ actor, params }) =>
		toReactionChangeRefusal(
			await reactionService.addReaction(params.postId, null, params.emoji, actor)
		)
);

export const { DELETE } = ApiRoute.serve(
	reactionEndpoints.removePostReaction,
	'admitted',
	async ({ actor, params }) =>
		toReactionChangeRefusal(
			await reactionService.removeReaction(params.postId, null, params.emoji, actor)
		)
);

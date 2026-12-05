import { reactionEndpoints } from '#lib/contracts/ReactionContract.ts';
import { reactionService } from '#lib/server/content/ReactionService.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { toReactionChangeRefusal } from '../../../../../ReactionRouteResponses.ts';

export const { PUT } = ApiRoute.serve(
	reactionEndpoints.addReplyReaction,
	'admitted',
	async ({ actor, params }) =>
		toReactionChangeRefusal(
			await reactionService.addReaction(params.postId, params.replyId, params.emoji, actor)
		)
);

export const { DELETE } = ApiRoute.serve(
	reactionEndpoints.removeReplyReaction,
	'admitted',
	async ({ actor, params }) =>
		toReactionChangeRefusal(
			await reactionService.removeReaction(params.postId, params.replyId, params.emoji, actor)
		)
);

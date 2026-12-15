import { postEndpoints } from '#lib/contracts/PostContract.ts';
import { replyService } from '#lib/server/content/ReplyService.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';

export const { GET } = ApiRoute.serve(
	postEndpoints.getLinkedReply,
	'admitted',
	async ({ actor, params }) =>
		(await replyService.findLinkedReply(params.postId, params.replyId, actor)) ??
		apiError(404, 'reply-not-found', 'This reply is unavailable.')
);

export const { DELETE } = ApiRoute.serve(
	postEndpoints.deleteReply,
	'signed-in',
	async ({ actor, params }) => {
		if (!(await replyService.deleteReply(params.postId, params.replyId, actor)))
			return apiError(404, 'reply-not-found', 'This reply is unavailable.');
	}
);

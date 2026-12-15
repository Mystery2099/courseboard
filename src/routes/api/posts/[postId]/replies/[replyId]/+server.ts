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

export const { PUT } = ApiRoute.serve(
	postEndpoints.updateReply,
	'onboarded',
	async ({ actor, params, body }) => {
		const result = await replyService.updateReply(params.postId, params.replyId, body, actor);
		switch (result.kind) {
			case 'updated':
				return result.reply;
			case 'reply-not-found':
				return apiError(404, 'reply-not-found', 'This reply does not exist.');
			case 'image-unavailable':
				return apiError(409, 'image-unavailable', 'An attached image is no longer available.');
		}
	}
);

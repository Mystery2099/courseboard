import { postEndpoints, type AcceptedReplyChangeResult } from '#lib/contracts/PostContract.ts';
import { postService } from '#lib/server/content/PostService.ts';
import { postNotFound } from '#lib/server/http/ApiErrors.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

function toResult(result: AcceptedReplyChangeResult) {
	switch (result.kind) {
		case 'changed':
			return result.post;
		case 'post-not-found':
			return postNotFound();
		case 'not-a-question':
			return apiError(409, 'not-a-question', 'Only questions have an accepted reply.');
		case 'reply-not-found':
			return apiError(404, 'reply-not-found', 'This reply does not belong to the question.');
	}
}

export const { PUT } = ApiRoute.serve(
	postEndpoints.chooseAcceptedReply,
	'admitted',
	async ({ actor, params, body }) =>
		toResult(await postService.chooseAcceptedReply(params.postId, body.replyId, actor))
);

export const { DELETE } = ApiRoute.serve(
	postEndpoints.clearAcceptedReply,
	'admitted',
	async ({ actor, params }) => toResult(await postService.clearAcceptedReply(params.postId, actor))
);

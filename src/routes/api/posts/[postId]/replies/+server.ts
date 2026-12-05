import { postEndpoints } from '#lib/contracts/PostContract.ts';
import { replyService } from '#lib/server/content/ReplyService.ts';
import { postNotFound } from '#lib/server/http/ApiErrors.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { GET } = ApiRoute.serve(
	postEndpoints.listReplies,
	'admitted',
	async ({ actor, params, query }) =>
		(await replyService.listReplies(params.postId, query, actor)) ?? postNotFound()
);

export const { POST } = ApiRoute.serve(
	postEndpoints.createReply,
	'onboarded',
	async ({ actor, params, body }) => {
		const result = await replyService.createReply(params.postId, body, actor);
		switch (result.kind) {
			case 'created':
				return result.reply;
			case 'post-not-found':
				return postNotFound();
			case 'post-locked':
				return apiError(409, 'post-locked', 'This thread is locked, so it has no new replies.');
			case 'parent-reply-unavailable':
				return apiError(
					409,
					'parent-reply-unavailable',
					'Reply to the post or to one of its top-level replies.'
				);
			case 'image-unavailable':
				return apiError(409, 'image-unavailable', 'An attached image is no longer available.');
		}
	}
);

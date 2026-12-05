import { moderationEndpoints } from '#lib/contracts/ModerationContract.ts';
import { postService } from '#lib/server/content/PostService.ts';
import { postNotFound } from '#lib/server/http/ApiErrors.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { PUT } = ApiRoute.serve(
	moderationEndpoints.removePost,
	'signed-in',
	async ({ actor, params, body }) => {
		if (!(await postService.removePost(params.postId, body, actor))) return postNotFound();
	}
);

export const { DELETE } = ApiRoute.serve(
	moderationEndpoints.restorePost,
	'signed-in',
	async ({ actor, params }) => {
		if (!(await postService.restorePost(params.postId, actor))) return postNotFound();
	}
);

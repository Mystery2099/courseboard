import { postEndpoints } from '#lib/contracts/PostContract.ts';
import { postService } from '#lib/server/content/PostService.ts';
import { postNotFound } from '#lib/server/http/ApiErrors.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { PUT } = ApiRoute.serve(
	postEndpoints.lockPost,
	'signed-in',
	async ({ actor, params }) =>
		(await postService.setLocked(params.postId, true, actor)) ?? postNotFound()
);

export const { DELETE } = ApiRoute.serve(
	postEndpoints.unlockPost,
	'signed-in',
	async ({ actor, params }) =>
		(await postService.setLocked(params.postId, false, actor)) ?? postNotFound()
);

import { postEndpoints } from '#lib/contracts/PostContract.ts';
import { postService } from '#lib/server/content/PostService.ts';
import { postNotFound } from '#lib/server/http/ApiErrors.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { GET } = ApiRoute.serve(
	postEndpoints.getPost,
	'admitted',
	async ({ actor, params }) => (await postService.getPost(params.postId, actor)) ?? postNotFound()
);

export const { DELETE } = ApiRoute.serve(
	postEndpoints.deletePost,
	'signed-in',
	async ({ actor, params }) => {
		if (!(await postService.deletePost(params.postId, actor))) return postNotFound();
	}
);

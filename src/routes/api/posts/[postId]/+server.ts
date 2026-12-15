import { postEndpoints } from '#lib/contracts/PostContract.ts';
import { postService } from '#lib/server/content/PostService.ts';
import { postNotFound } from '#lib/server/http/ApiErrors.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { GET } = ApiRoute.serve(
	postEndpoints.getPost,
	'admitted',
	async ({ actor, params }) => (await postService.getPost(params.postId, actor)) ?? postNotFound()
);

export const { PUT } = ApiRoute.serve(
	postEndpoints.updatePost,
	'onboarded',
	async ({ actor, params, body }) => {
		const result = await postService.updatePost(params.postId, body, actor);
		switch (result.kind) {
			case 'updated':
				return result.post;
			case 'post-not-found':
				return postNotFound();
			case 'image-unavailable':
				return apiError(409, 'image-unavailable', 'An attached image is no longer available.');
		}
	}
);

export const { DELETE } = ApiRoute.serve(
	postEndpoints.deletePost,
	'signed-in',
	async ({ actor, params }) => {
		if (!(await postService.deletePost(params.postId, actor))) return postNotFound();
	}
);

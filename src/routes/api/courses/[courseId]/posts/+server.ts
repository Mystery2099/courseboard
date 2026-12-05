import { postEndpoints } from '#lib/contracts/PostContract.ts';
import { postService } from '#lib/server/content/PostService.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { courseNotFound } from '#lib/server/http/ApiErrors.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { GET } = ApiRoute.serve(
	postEndpoints.listPosts,
	'admitted',
	async ({ actor, params, query }) =>
		(await postService.listPosts(params.courseId, query, actor)) ?? courseNotFound()
);

export const { POST } = ApiRoute.serve(
	postEndpoints.createPost,
	'onboarded',
	async ({ actor, params, body }) => {
		const result = await postService.createPost(params.courseId, body, actor);
		switch (result.kind) {
			case 'created':
				return result.post;
			case 'course-not-found':
				return courseNotFound();
			case 'image-unavailable':
				return apiError(409, 'image-unavailable', 'An attached image is no longer available.');
		}
	}
);

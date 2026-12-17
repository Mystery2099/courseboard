import { reviewEndpoints } from '#lib/contracts/ReviewContract.ts';
import { reviewService } from '#lib/server/content/ReviewService.ts';
import { postNotFound } from '#lib/server/http/ApiErrors.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { PUT } = ApiRoute.serve(
	reviewEndpoints.updateReview,
	'onboarded',
	async ({ actor, params, body }) => {
		const result = await reviewService.updateReview(params.postId, body, actor);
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

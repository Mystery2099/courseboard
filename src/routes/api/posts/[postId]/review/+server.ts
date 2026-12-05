import { reviewEndpoints } from '#lib/contracts/ReviewContract.ts';
import { reviewService } from '#lib/server/content/ReviewService.ts';
import { postNotFound } from '#lib/server/http/ApiErrors.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { PUT } = ApiRoute.serve(
	reviewEndpoints.updateReview,
	'onboarded',
	async ({ actor, params, body }) =>
		(await reviewService.updateReview(params.postId, body, actor)) ?? postNotFound()
);

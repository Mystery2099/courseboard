import { reviewEndpoints } from '#lib/contracts/ReviewContract.ts';
import { reviewService } from '#lib/server/content/ReviewService.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { courseNotFound } from '#lib/server/http/ApiErrors.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { GET } = ApiRoute.serve(
	reviewEndpoints.getCourseContext,
	'admitted',
	async ({ actor, params }) =>
		(await reviewService.getCourseContext(params.courseId, actor)) ?? courseNotFound()
);

export const { POST } = ApiRoute.serve(
	reviewEndpoints.createReview,
	'onboarded',
	async ({ actor, params, body }) => {
		const result = await reviewService.createReview(params.courseId, body, actor);
		switch (result.kind) {
			case 'created':
				return result.post;
			case 'course-not-found':
				return courseNotFound();
			case 'history-required':
				return apiError(
					409,
					result.kind,
					'Choose a Taking or Took entry for this course. Your history may have changed.'
				);
			case 'review-exists':
				return apiError(
					409,
					result.kind,
					'You already have a review for this course. Edit it instead.'
				);
			case 'image-unavailable':
				return apiError(409, 'image-unavailable', 'An attached image is no longer available.');
		}
	}
);

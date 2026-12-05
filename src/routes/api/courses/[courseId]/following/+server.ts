import { courseFollowingEndpoints } from '#lib/contracts/CourseFollowingContract.ts';
import { courseFollowingService } from '#lib/server/catalog/CourseFollowingService.ts';
import { courseNotFound } from '#lib/server/http/ApiErrors.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { PUT } = ApiRoute.serve(
	courseFollowingEndpoints.followCourse,
	'admitted',
	async ({ actor, params }) =>
		(await courseFollowingService.followCourse(params.courseId, actor)) ?? courseNotFound()
);

export const { DELETE } = ApiRoute.serve(
	courseFollowingEndpoints.unfollowCourse,
	'admitted',
	async ({ actor, params }) =>
		(await courseFollowingService.unfollowCourse(params.courseId, actor)) ?? courseNotFound()
);

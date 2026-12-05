import { courseFollowingEndpoints } from '#lib/contracts/CourseFollowingContract.ts';
import { courseFollowingService } from '#lib/server/catalog/CourseFollowingService.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { GET } = ApiRoute.serve(
	courseFollowingEndpoints.listFollowedCourses,
	'signed-in',
	({ actor }) => courseFollowingService.listFollowedCourses(actor)
);

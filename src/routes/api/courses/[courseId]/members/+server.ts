import { courseMembersEndpoints } from '#lib/contracts/CourseMembersContract.ts';
import { courseMembersService } from '#lib/server/catalog/CourseMembersService.ts';
import { courseNotFound } from '#lib/server/http/ApiErrors.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { GET } = ApiRoute.serve(
	courseMembersEndpoints.listCourseMembers,
	'signed-in',
	async ({ actor, params }) =>
		(await courseMembersService.listMembers(params.courseId, actor)) ?? courseNotFound()
);

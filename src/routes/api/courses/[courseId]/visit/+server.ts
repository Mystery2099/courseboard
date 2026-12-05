import { courseCatalogEndpoints } from '#lib/contracts/CourseCatalogContract.ts';
import { courseNavigationService } from '#lib/server/catalog/CourseNavigationService.ts';
import { courseNotFound } from '#lib/server/http/ApiErrors.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { PUT } = ApiRoute.serve(
	courseCatalogEndpoints.recordCourseVisit,
	'admitted',
	async ({ actor, params }) => {
		const isRecorded = await courseNavigationService.recordCourseVisit(params.courseId, actor);
		return isRecorded ? { recorded: true as const } : courseNotFound();
	}
);

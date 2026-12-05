import { ApiRequest } from '#lib/client/ApiRequest.ts';
import { courseCatalogEndpoints } from '#lib/contracts/CourseCatalogContract.ts';

export class CourseNavigationApiClient {
	/** Records the course as the last visited one, which sign-in resumes. */
	static async recordVisit(courseId: string): Promise<void> {
		await ApiRequest.send(courseCatalogEndpoints.recordCourseVisit, { params: { courseId } });
	}
}

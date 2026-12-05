import type { QueryClient } from '@tanstack/svelte-query';
import { courseCatalogQueryKeys } from '#lib/client/catalog/CourseCatalogApiClient.ts';
import { CourseFollowingApiClient } from '#lib/client/catalog/CourseFollowingApiClient.ts';

/** Follows and unfollows courses, then refreshes the institution's course list either way. */
export class CourseFollowingMutations {
	constructor(private readonly queryClient: QueryClient) {}

	async setFollowing(
		courseId: string,
		institutionId: string,
		shouldFollow: boolean
	): Promise<void> {
		try {
			if (shouldFollow) await CourseFollowingApiClient.followCourse(courseId);
			else await CourseFollowingApiClient.unfollowCourse(courseId);
		} finally {
			await this.queryClient.invalidateQueries({
				queryKey: courseCatalogQueryKeys.courses(institutionId)
			});
		}
	}
}

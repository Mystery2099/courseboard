import { ApiEndpoint, emptyRequestBodySchema } from './ApiEndpoint.ts';

export interface FollowedCourseResponse {
	id: string;
	code: string;
	title: string;
	institutionName: string;
}

export interface FollowedCourseListResponse {
	courses: FollowedCourseResponse[];
}

export interface FollowingStateResponse {
	isFollowed: boolean;
}

export const courseFollowingEndpoints = {
	listFollowedCourses: ApiEndpoint.get('/api/following').returning<FollowedCourseListResponse>(),
	/** Follows the course; repeating the request has no further effect. */
	followCourse: ApiEndpoint.put('/api/courses/[courseId]/following')
		.withJsonBody(emptyRequestBodySchema)
		.returning<FollowingStateResponse>(),
	unfollowCourse: ApiEndpoint.delete(
		'/api/courses/[courseId]/following'
	).returning<FollowingStateResponse>()
};

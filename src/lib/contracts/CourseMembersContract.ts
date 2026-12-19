import { ApiEndpoint } from './ApiEndpoint.ts';

export type CourseStaffRole = 'administrator' | 'moderator';

export interface CourseMemberResponse {
	username: string;
	displayName: string;
}

export interface CourseStaffMemberResponse extends CourseMemberResponse {
	role: CourseStaffRole;
}

/**
 * The people of a course: platform administrators, the course's moderators, and students who show
 * a Taking or Took entry for it on their profile. Each person appears once, under their highest role.
 */
export interface CourseMembersResponse {
	staff: CourseStaffMemberResponse[];
	taking: CourseMemberResponse[];
	took: CourseMemberResponse[];
	/** True when more students show the course than the list returns. */
	hasMoreStudents: boolean;
}

export const courseMembersEndpoints = {
	listCourseMembers: ApiEndpoint.get(
		'/api/courses/[courseId]/members'
	).returning<CourseMembersResponse>()
};

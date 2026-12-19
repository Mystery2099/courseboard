import { ApiRequest } from '#lib/client/ApiRequest.ts';
import {
	courseMembersEndpoints,
	type CourseMembersResponse
} from '#lib/contracts/CourseMembersContract.ts';

export const courseMembersQueryKeys = {
	all: ['catalog', 'members'] as const,
	members: (courseId: string) => ['catalog', 'members', courseId] as const
};

export class CourseMembersApiClient {
	static listMembers(courseId: string): Promise<CourseMembersResponse> {
		return ApiRequest.send(courseMembersEndpoints.listCourseMembers, { params: { courseId } });
	}
}

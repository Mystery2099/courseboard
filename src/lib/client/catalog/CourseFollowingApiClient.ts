import { ApiRequest } from '#lib/client/ApiRequest.ts';
import {
	courseFollowingEndpoints,
	type FollowingStateResponse
} from '#lib/contracts/CourseFollowingContract.ts';

export class CourseFollowingApiClient {
	static followCourse(courseId: string): Promise<FollowingStateResponse> {
		return ApiRequest.send(courseFollowingEndpoints.followCourse, { params: { courseId } });
	}

	static async unfollowCourse(courseId: string): Promise<void> {
		await ApiRequest.send(courseFollowingEndpoints.unfollowCourse, { params: { courseId } });
	}
}

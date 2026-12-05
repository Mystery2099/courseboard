import { ApiRequest } from '#lib/client/ApiRequest.ts';
import type { PostDetailResponse } from '#lib/contracts/PostContract.ts';
import {
	reviewEndpoints,
	type CourseReviewContextResponse,
	type CreateReviewRequest,
	type UpdateReviewRequest
} from '#lib/contracts/ReviewContract.ts';

export const reviewQueryKeys = {
	all: ['reviews'] as const,
	context: (courseId: string) => [...reviewQueryKeys.all, 'context', courseId] as const
};

export class ReviewApiClient {
	static getCourseContext(courseId: string): Promise<CourseReviewContextResponse> {
		return ApiRequest.send(reviewEndpoints.getCourseContext, { params: { courseId } });
	}

	static createReview(courseId: string, request: CreateReviewRequest): Promise<PostDetailResponse> {
		return ApiRequest.send(reviewEndpoints.createReview, { params: { courseId }, body: request });
	}

	static updateReview(postId: string, request: UpdateReviewRequest): Promise<PostDetailResponse> {
		return ApiRequest.send(reviewEndpoints.updateReview, { params: { postId }, body: request });
	}
}

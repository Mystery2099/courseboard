import type { QueryClient } from '@tanstack/svelte-query';
import { postQueryKeys } from '#lib/client/content/PostApiClient.ts';
import { ReviewApiClient, reviewQueryKeys } from '#lib/client/content/ReviewApiClient.ts';
import type { PostDetailResponse } from '#lib/contracts/PostContract.ts';
import type {
	CourseReviewContextResponse,
	CreateReviewRequest,
	UpdateReviewRequest
} from '#lib/contracts/ReviewContract.ts';

/** Writes reviews and refreshes the cached data that shows them. */
export class ReviewMutations {
	constructor(private readonly queryClient: QueryClient) {}

	createReview(courseId: string, request: CreateReviewRequest): Promise<PostDetailResponse> {
		return this.saveReview(courseId, () => ReviewApiClient.createReview(courseId, request));
	}

	updateReview(
		courseId: string,
		postId: string,
		request: UpdateReviewRequest
	): Promise<PostDetailResponse> {
		return this.saveReview(courseId, () => ReviewApiClient.updateReview(postId, request));
	}

	/** The review still blocks another, so only the way to delete it goes, even if the refetch fails. */
	forgetDeletedRemovedReview(courseId: string): void {
		this.queryClient.setQueryData<CourseReviewContextResponse>(
			reviewQueryKeys.context(courseId),
			(cached) => cached && { ...cached, ownReviewId: null }
		);
		void this.queryClient.invalidateQueries({ queryKey: reviewQueryKeys.context(courseId) });
	}

	private async saveReview(
		courseId: string,
		send: () => Promise<PostDetailResponse>
	): Promise<PostDetailResponse> {
		let post: PostDetailResponse;
		try {
			post = await send();
		} catch (error) {
			// Eligibility or an existing review may have changed in another tab.
			void this.queryClient.invalidateQueries({ queryKey: reviewQueryKeys.context(courseId) });
			throw error;
		}
		this.queryClient.setQueryData(postQueryKeys.detail(post.id), post);
		await Promise.all([
			this.queryClient.invalidateQueries({ queryKey: postQueryKeys.lists(courseId) }),
			this.queryClient.invalidateQueries({ queryKey: reviewQueryKeys.context(courseId) })
		]);
		return post;
	}
}

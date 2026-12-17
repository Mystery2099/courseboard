import { z } from 'zod';
import { academicTermSchema, type AcademicTerm } from './AcademicHistoryContract.ts';
import { objectIdSchema } from './ApiContract.ts';
import { createPostSchema, type PostDetailResponse } from './PostContract.ts';
import { ApiEndpoint } from './ApiEndpoint.ts';

export const REVIEW_PARTICIPATION_STATUSES = ['taking', 'took'] as const;
export type ReviewParticipationStatus = (typeof REVIEW_PARTICIPATION_STATUSES)[number];

/** Participation is a publication snapshot, not a live link to a private history entry. */
export interface ReviewData {
	status: ReviewParticipationStatus;
	term: AcademicTerm;
	workload: number;
	wouldTakeAgain: boolean;
}

/**
 * The whole edited review. `images` works as in `updatePostSchema`: images left out are deleted. The
 * participation snapshot can't be edited.
 */
export const updateReviewSchema = createPostSchema
	.pick({ title: true, bodyMarkdown: true, images: true })
	.extend({
		workload: z.number().int().min(1).max(5),
		wouldTakeAgain: z.boolean()
	});

/** The acknowledged status and term must still match the entry when the review is published. */
export const createReviewSchema = updateReviewSchema.extend({
	historyEntryId: objectIdSchema,
	acknowledgedStatus: z.enum(REVIEW_PARTICIPATION_STATUSES),
	acknowledgedTerm: academicTermSchema,
	disclosureAcknowledged: z.literal(true)
});

export type CreateReviewRequest = z.input<typeof createReviewSchema>;
export type ParsedCreateReviewRequest = z.output<typeof createReviewSchema>;
export type UpdateReviewRequest = z.input<typeof updateReviewSchema>;
export type ParsedUpdateReviewRequest = z.output<typeof updateReviewSchema>;

export interface ReviewAttemptResponse {
	id: string;
	status: ReviewParticipationStatus;
	term: AcademicTerm;
}

export interface ReviewStatisticsResponse {
	reviewCount: number;
	averageWorkload: number | null;
	wouldTakeAgainPercentage: number | null;
}

/** Attempts and the existing review belong only to the caller; statistics use published reviews. */
export interface CourseReviewContextResponse {
	statistics: ReviewStatisticsResponse;
	/**
	 * The caller's published or removed review, which they may delete. Null when they have none here
	 * or already deleted it.
	 */
	ownReviewId: string | null;
	/**
	 * A removed review still counts as the caller's one review, also once they delete it, so they
	 * can't write another.
	 */
	isOwnReviewRemoved: boolean;
	attempts: ReviewAttemptResponse[];
}

export type ReviewCreationResult =
	| { kind: 'created'; post: PostDetailResponse }
	| { kind: 'course-not-found' }
	| { kind: 'history-required' }
	| { kind: 'review-exists' }
	| { kind: 'image-unavailable' };

export const reviewEndpoints = {
	getCourseContext: ApiEndpoint.get(
		'/api/courses/[courseId]/reviews'
	).returning<CourseReviewContextResponse>(),
	createReview: ApiEndpoint.post('/api/courses/[courseId]/reviews')
		.withJsonBody(createReviewSchema)
		.creating<PostDetailResponse>(),
	updateReview: ApiEndpoint.put('/api/posts/[postId]/review')
		.withJsonBody(updateReviewSchema)
		.returning<PostDetailResponse>()
};

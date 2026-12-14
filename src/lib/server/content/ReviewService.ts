import { ObjectId } from 'mongodb';
import { courseIdSchema } from '#lib/contracts/CourseCatalogContract.ts';
import { postIdSchema, type PostDetailResponse } from '#lib/contracts/PostContract.ts';
import {
	type CourseReviewContextResponse,
	type CreateReviewRequest,
	type ReviewCreationResult,
	type UpdateReviewRequest
} from '#lib/contracts/ReviewContract.ts';
import { AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import { courseRepository, type CourseRepository } from '#lib/server/catalog/CourseRepository.ts';
import {
	academicHistoryRepository,
	type AcademicHistoryRepository
} from '#lib/server/history/AcademicHistoryRepository.ts';
import type { FixedWindowRateLimiter } from '#lib/server/limits/FixedWindowRateLimiter.ts';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import { MongoErrorClassifier } from '#lib/server/persistence/MongoErrorClassifier.ts';
import {
	contentEventPublisher,
	type ContentEventPublisher
} from '#lib/server/realtime/ContentEventPublisher.ts';
import {
	courseModerationAccess,
	type CourseModerationAccess
} from '#lib/server/moderation/CourseModerationAccess.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { postCreationRateLimiter } from './ContentCreationRateLimits.ts';
import type { PostDocument } from './Post.ts';
import { postRepository, type PostRepository } from './PostRepository.ts';
import { PostResponseMapper } from './PostResponseMapper.ts';
import { reviewRepository, type ReviewRepository } from './ReviewRepository.ts';
import { profanityFilter, type ProfanityFilter } from '#lib/server/profanity/ProfanityFilter.ts';

/**
 * Reviews deliberately disclose a participation snapshot copied from history when publishing.
 * No review operation changes history or following. Editing remains possible after history changes.
 */
export class ReviewService {
	constructor(
		private readonly reviews: ReviewRepository,
		private readonly posts: PostRepository,
		private readonly histories: AcademicHistoryRepository,
		private readonly courses: CourseRepository,
		private readonly events: ContentEventPublisher,
		private readonly moderation: CourseModerationAccess,
		/** Shared with PostService, so reviews count toward the author's post limit. */
		private readonly postsByAuthor: FixedWindowRateLimiter,
		private readonly wordFilter: ProfanityFilter
	) {}

	async getCourseContext(
		courseId: string,
		actor: ApplicationUser | null
	): Promise<CourseReviewContextResponse | null> {
		const user = AccessPolicy.requireAdmittedUser(actor);
		const parsedCourseId = courseIdSchema.safeParse(courseId);
		if (!parsedCourseId.success) return null;
		const id = new ObjectId(parsedCourseId.data);
		const userId = new ObjectId(user.id);
		const [courseExists, statistics, ownReview, attempts] = await Promise.all([
			this.courses.exists(id),
			this.reviews.getStatistics(id),
			this.reviews.findByAuthor(id, userId),
			this.histories.findReviewAttempts(userId, id)
		]);
		if (!courseExists) return null;
		return {
			statistics,
			ownReviewId: ownReview && ownReview.state !== 'deleted' ? ownReview._id.toHexString() : null,
			isOwnReviewRemoved: ownReview !== null && ownReview.state !== 'published',
			attempts: attempts.map((attempt) => ({
				id: attempt._id.toHexString(),
				status: attempt.status,
				term: attempt.term
			}))
		};
	}

	async createReview(
		courseId: string,
		request: CreateReviewRequest,
		actor: ApplicationUser | null
	): Promise<ReviewCreationResult> {
		const author = AccessPolicy.requireOnboardedUser(actor);
		const parsedCourseId = courseIdSchema.safeParse(courseId);
		if (!parsedCourseId.success) return { kind: 'course-not-found' };
		const id = new ObjectId(parsedCourseId.data);
		const authorId = new ObjectId(author.id);
		const [courseExists, existingReview, attempt] = await Promise.all([
			this.courses.exists(id),
			this.reviews.findByAuthor(id, authorId),
			this.histories.findReviewAttempt(new ObjectId(request.historyEntryId), authorId, id)
		]);
		if (!courseExists) return { kind: 'course-not-found' };
		if (existingReview) return { kind: 'review-exists' };
		if (
			!attempt ||
			attempt.status !== request.acknowledgedStatus ||
			attempt.term.season !== request.acknowledgedTerm.season ||
			attempt.term.year !== request.acknowledgedTerm.year
		) {
			return { kind: 'history-required' };
		}
		await this.wordFilter.requireAllowed({
			plainTextFields: { title: request.title },
			markdownFields: { bodyMarkdown: request.bodyMarkdown }
		});
		this.postsByAuthor.acquireOrThrow(author.id, 'too-many-posts');
		// Read before the insert, so a failed lookup can't fail a saved review.
		const authorCanModerate = await this.moderation.canModerate(author, id);

		const now = new Date();
		const post: PostDocument = {
			_id: new ObjectId(),
			courseId: id,
			kind: 'review',
			authorId,
			title: request.title,
			bodyMarkdown: request.bodyMarkdown,
			reviewData: {
				status: attempt.status,
				term: attempt.term,
				workload: request.workload,
				wouldTakeAgain: request.wouldTakeAgain
			},
			replyCount: 0,
			acceptedReplyId: null,
			lockedAt: null,
			state: 'published',
			createdAt: now,
			lastActivityAt: now
		};
		await DatabaseIndexInitializer.ensureIndexes();
		try {
			await this.posts.insert(post);
		} catch (cause) {
			if (!MongoErrorClassifier.isDuplicateKeyError(cause)) {
				throw cause;
			}
			if (!(await this.reviews.findByAuthor(id, authorId))) throw cause;
			return { kind: 'review-exists' };
		}
		this.events.publishPostCreated(
			{
				courseId: id.toHexString(),
				postId: post._id.toHexString(),
				kind: post.kind
			},
			author.id
		);
		const { username, displayName } = author.profile;
		return {
			kind: 'created',
			post: PostResponseMapper.toDetailResponse(
				{ ...post, author: { username, displayName } },
				author,
				authorCanModerate
			)
		};
	}

	/** An unknown review, another author's review, and removed content all answer not found. */
	async updateReview(
		postId: string,
		changes: UpdateReviewRequest,
		actor: ApplicationUser | null
	): Promise<PostDetailResponse | null> {
		const author = AccessPolicy.requireOnboardedUser(actor);
		const parsedPostId = postIdSchema.safeParse(postId);
		if (!parsedPostId.success) return null;
		const id = new ObjectId(parsedPostId.data);
		await this.wordFilter.requireAllowed({
			plainTextFields: { title: changes.title },
			markdownFields: { bodyMarkdown: changes.bodyMarkdown }
		});
		if (!(await this.reviews.updateOwned(id, new ObjectId(author.id), changes, new Date()))) {
			return null;
		}
		const post = await this.posts.findById(id);
		if (!post) return null;
		return PostResponseMapper.toDetailResponse(
			post,
			author,
			await this.moderation.canModerate(author, post.courseId)
		);
	}
}

export const reviewService = new ReviewService(
	reviewRepository,
	postRepository,
	academicHistoryRepository,
	courseRepository,
	contentEventPublisher,
	courseModerationAccess,
	postCreationRateLimiter,
	profanityFilter
);

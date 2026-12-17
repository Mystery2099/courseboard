import { ObjectId } from 'mongodb';
import { courseIdSchema } from '#lib/contracts/CourseCatalogContract.ts';
import { postIdSchema, type PostUpdateResult } from '#lib/contracts/PostContract.ts';
import type { ImageAttachment } from '#lib/contracts/ImageContract.ts';
import {
	type CourseReviewContextResponse,
	type ParsedCreateReviewRequest,
	type ParsedUpdateReviewRequest,
	type ReviewCreationResult
} from '#lib/contracts/ReviewContract.ts';
import { AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import { courseRepository, type CourseRepository } from '#lib/server/catalog/CourseRepository.ts';
import {
	academicHistoryRepository,
	type AcademicHistoryRepository
} from '#lib/server/history/AcademicHistoryRepository.ts';
import type { FixedWindowRateLimiter } from '#lib/server/limits/FixedWindowRateLimiter.ts';
import { ImageUnavailableError, type AttachedImage } from '#lib/server/media/AttachedImage.ts';
import { imageService, type ImageService } from '#lib/server/media/ImageService.ts';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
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
import { profanityFilter, ProfanityFilter } from '#lib/server/profanity/ProfanityFilter.ts';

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
		private readonly images: ImageService,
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
		request: ParsedCreateReviewRequest,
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
			plainTextFields: {
				title: request.title,
				...ProfanityFilter.imageDescriptionFields(request.images)
			},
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
			await this.insertReview(post, request.images);
		} catch (cause) {
			// A concurrent review by the same author may have claimed the images first.
			if (cause instanceof ImageUnavailableError) {
				return (await this.reviews.findByAuthor(id, authorId))
					? { kind: 'review-exists' }
					: { kind: 'image-unavailable' };
			}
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

	/**
	 * Replaces the author's own review, keeping its participation snapshot. Images left out are
	 * deleted. An unknown review, another author's review, and removed content all answer not found.
	 */
	async updateReview(
		postId: string,
		changes: ParsedUpdateReviewRequest,
		actor: ApplicationUser | null
	): Promise<PostUpdateResult> {
		const author = AccessPolicy.requireOnboardedUser(actor);
		const parsedPostId = postIdSchema.safeParse(postId);
		if (!parsedPostId.success) return { kind: 'post-not-found' };
		const id = new ObjectId(parsedPostId.data);
		const authorId = new ObjectId(author.id);
		const before = await this.posts.findById(id);
		if (!before?.authorId.equals(authorId) || before.kind !== 'review' || !before.reviewData) {
			return { kind: 'post-not-found' };
		}
		await this.wordFilter.requireAllowed({
			plainTextFields: {
				title: changes.title,
				...ProfanityFilter.imageDescriptionFields(changes.images)
			},
			markdownFields: { bodyMarkdown: changes.bodyMarkdown }
		});
		// Read before the write, so a saved edit always gets its response.
		const authorCanModerate = await this.moderation.canModerate(author, before.courseId);

		// The transaction checks the review again, so a removal or deletion since the read above wins.
		let stored: { images: AttachedImage[]; releasedImages: AttachedImage[]; editedAt: Date };
		try {
			stored = await mongoClientProvider.runInTransaction(async (session) => {
				const current = await this.reviews.findEditable(id, authorId, session);
				if (!current) throw new ReviewNotEditableError();
				const replacement = await this.images.replaceImages(
					current.images ?? [],
					changes.images,
					authorId,
					{ postId: id, replyId: null },
					session
				);
				// Throwing aborts the transaction, so no new image stays claimed without the edit.
				if (!replacement) throw new ImageUnavailableError();
				const editedAt = new Date();
				const isUpdated = await this.reviews.updateOwned(
					id,
					authorId,
					{ ...changes, images: replacement.images },
					editedAt,
					session
				);
				if (!isUpdated) throw new ReviewNotEditableError();
				return { ...replacement, editedAt };
			});
		} catch (cause) {
			if (cause instanceof ImageUnavailableError) return { kind: 'image-unavailable' };
			if (cause instanceof ReviewNotEditableError) return { kind: 'post-not-found' };
			throw cause;
		}
		void this.images
			.deleteReleasedImages(stored.releasedImages)
			.catch((cause: unknown) =>
				console.error("Couldn't delete an edited review's images:", cause)
			);
		this.events.publishPostEdited({
			courseId: before.courseId.toHexString(),
			postId: parsedPostId.data
		});
		return {
			kind: 'updated',
			post: PostResponseMapper.toDetailResponse(
				{
					...before,
					title: changes.title,
					bodyMarkdown: changes.bodyMarkdown,
					reviewData: {
						...before.reviewData,
						workload: changes.workload,
						wouldTakeAgain: changes.wouldTakeAgain
					},
					images: stored.images,
					editedAt: stored.editedAt
				},
				author,
				authorCanModerate
			)
		};
	}

	/** Claims the images and inserts the review together, or does neither. */
	private async insertReview(
		post: PostDocument,
		attachments: readonly ImageAttachment[]
	): Promise<void> {
		if (attachments.length === 0) {
			await this.posts.insert(post);
			return;
		}
		await mongoClientProvider.runInTransaction(async (session) => {
			const images = await this.images.attachImages(
				attachments,
				post.authorId,
				{ postId: post._id, replyId: null },
				session
			);
			// Throwing aborts the transaction, so no image stays claimed without its review.
			if (!images) throw new ImageUnavailableError();
			post.images = images;
			await this.posts.insert(post, session);
		});
	}
}

/** Aborts an edit's transaction when the review stopped being editable, so no image change commits. */
class ReviewNotEditableError extends Error {}

export const reviewService = new ReviewService(
	reviewRepository,
	postRepository,
	academicHistoryRepository,
	courseRepository,
	contentEventPublisher,
	courseModerationAccess,
	imageService,
	postCreationRateLimiter,
	profanityFilter
);

import { afterEach, describe, expect, it, vi } from 'vitest';
import { MongoServerError, ObjectId, type ClientSession } from 'mongodb';
import { createReviewSchema, updateReviewSchema } from '#lib/contracts/ReviewContract.ts';
import { CourseRepository } from '#lib/server/catalog/CourseRepository.ts';
import { AcademicHistoryRepository } from '#lib/server/history/AcademicHistoryRepository.ts';
import { FixedWindowRateLimiter } from '#lib/server/limits/FixedWindowRateLimiter.ts';
import { ImageRepository } from '#lib/server/media/ImageRepository.ts';
import { ImageService } from '#lib/server/media/ImageService.ts';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { CourseModerationAccess } from '#lib/server/moderation/CourseModerationAccess.ts';
import { ModeratorAssignmentRepository } from '#lib/server/moderation/ModeratorAssignmentRepository.ts';
import type { PostDetail } from './Post.ts';
import { PostRepository } from './PostRepository.ts';
import { ReviewRepository } from './ReviewRepository.ts';
import { ReviewService } from './ReviewService.ts';
import { ProfanityFilter } from '#lib/server/profanity/ProfanityFilter.ts';
import { ProfanityTermRepository } from '#lib/server/profanity/ProfanityTermRepository.ts';

const author: ApplicationUser = {
	id: '000000000000000000000001',
	clerkUserId: 'review-author',
	role: 'member',
	status: 'active',
	profile: {
		username: 'alex_m',
		displayName: 'Alex M',
		primaryInstitutionId: '000000000000000000000009',
		isPrimaryInstitutionHidden: false,
		showsMediaLinks: false
	}
};
const courseId = new ObjectId('000000000000000000000002');
const entryId = new ObjectId('000000000000000000000004');
const postId = new ObjectId('000000000000000000000005');
const attempt = {
	_id: entryId,
	status: 'taking' as const,
	term: { season: 'fall' as const, year: 2026 }
};
const request = {
	historyEntryId: entryId.toHexString(),
	acknowledgedStatus: 'taking',
	acknowledgedTerm: { season: 'fall', year: 2026 },
	disclosureAcknowledged: true,
	title: '  Start the project early  ',
	bodyMarkdown: 'The labs are useful.',
	workload: 4,
	wouldTakeAgain: false
};

function createEventPublisher() {
	return {
		publishPostCreated: vi.fn(),
		publishReplyCreated: vi.fn(),
		publishPostEdited: vi.fn(),
		publishReplyEdited: vi.fn(),
		publishReplyDeleted: vi.fn(),
		publishPostLockChanged: vi.fn(),
		publishPostRemoved: vi.fn(),
		publishReactionChanged: vi.fn(),
		publishMentionCreated: vi.fn()
	};
}

function createProfanityFilterWithoutTerms() {
	const terms = new ProfanityTermRepository();
	vi.spyOn(terms, 'findAll').mockResolvedValue([]);
	return new ProfanityFilter(terms);
}

function createService() {
	const reviews = new ReviewRepository();
	const posts = new PostRepository();
	const histories = new AcademicHistoryRepository();
	const courses = new CourseRepository();
	const assignments = new ModeratorAssignmentRepository();
	vi.spyOn(assignments, 'isAssigned').mockResolvedValue(false);
	vi.spyOn(DatabaseIndexInitializer, 'ensureIndexes').mockResolvedValue();
	vi.spyOn(courses, 'exists').mockResolvedValue(true);
	vi.spyOn(reviews, 'findByAuthor').mockResolvedValue(null);
	vi.spyOn(histories, 'findReviewAttempt').mockResolvedValue(attempt);
	vi.spyOn(posts, 'insert').mockResolvedValue();
	vi.spyOn(mongoClientProvider, 'runInTransaction').mockImplementation((work) =>
		work({} as ClientSession)
	);
	const events = createEventPublisher();
	const images = new ImageService(new ImageRepository(), null, new FixedWindowRateLimiter(1, 1));
	return {
		events,
		service: new ReviewService(
			reviews,
			posts,
			histories,
			courses,
			events,
			new CourseModerationAccess(assignments),
			images,
			new FixedWindowRateLimiter(100, 60_000),
			createProfanityFilterWithoutTerms()
		),
		reviews,
		posts,
		histories,
		courses,
		images
	};
}

afterEach(() => vi.restoreAllMocks());

describe('review service', () => {
	it('publishes only the caller’s selected participation snapshot, ignoring forged fields', async () => {
		const { service, posts, histories, events } = createService();
		const result = await service.createReview(
			courseId.toHexString(),
			createReviewSchema.parse({
				...request,
				authorId: '000000000000000000000099',
				courseId: '000000000000000000000099',
				reviewData: { status: 'took', term: { season: 'spring', year: 2000 } },
				visibility: 'visible',
				state: 'removed',
				privateNote: 'Never publish this.'
			}),
			author
		);

		expect(histories.findReviewAttempt).toHaveBeenCalledWith(
			entryId,
			new ObjectId(author.id),
			courseId
		);
		expect(posts.insert).toHaveBeenCalledWith(
			expect.objectContaining({
				courseId,
				authorId: new ObjectId(author.id),
				kind: 'review',
				title: 'Start the project early',
				state: 'published',
				reviewData: {
					status: 'taking',
					term: attempt.term,
					workload: 4,
					wouldTakeAgain: false
				}
			})
		);
		expect(result).toMatchObject({
			kind: 'created',
			post: { viewerPermissions: { canEditReview: true, canChooseAcceptedReply: false } }
		});
		expect(JSON.stringify(result)).not.toContain('privateNote');
		expect(JSON.stringify(result)).not.toContain('visibility');
		expect(events.publishPostCreated).toHaveBeenCalledExactlyOnceWith(
			{
				courseId: courseId.toHexString(),
				postId: result.kind === 'created' ? result.post.id : null,
				kind: 'review'
			},
			author.id
		);
	});

	it('requires disclosure acknowledgement and valid ratings', () => {
		for (const invalid of [
			{ disclosureAcknowledged: false },
			{ workload: 0 },
			{ workload: 6 },
			{ workload: 2.5 },
			{ wouldTakeAgain: 'false' }
		]) {
			expect(createReviewSchema.safeParse({ ...request, ...invalid }).success).toBe(false);
		}
	});

	it('refuses an entry whose status or term changed after the disclosure was acknowledged', async () => {
		const { service, posts } = createService();
		for (const changed of [
			{ acknowledgedStatus: 'took' },
			{ acknowledgedTerm: { season: 'spring', year: 2026 } },
			{ acknowledgedTerm: { season: 'fall', year: 2025 } }
		]) {
			expect(
				await service.createReview(
					courseId.toHexString(),
					createReviewSchema.parse({ ...request, ...changed }),
					author
				)
			).toEqual({ kind: 'history-required' });
		}
		expect(posts.insert).not.toHaveBeenCalled();
	});

	it('refuses a nonqualifying, missing, other-owner, or other-course attempt', async () => {
		const { service, posts, histories } = createService();
		vi.spyOn(histories, 'findReviewAttempt').mockResolvedValue(null);

		expect(
			await service.createReview(courseId.toHexString(), createReviewSchema.parse(request), author)
		).toEqual({
			kind: 'history-required'
		});
		expect(posts.insert).not.toHaveBeenCalled();
	});

	it('reports both an existing review and a concurrent duplicate as conflicts', async () => {
		const { service, reviews, posts, events } = createService();
		const findExisting = vi.spyOn(reviews, 'findByAuthor').mockResolvedValue({ _id: postId });
		expect(
			await service.createReview(courseId.toHexString(), createReviewSchema.parse(request), author)
		).toEqual({
			kind: 'review-exists'
		});
		expect(posts.insert).not.toHaveBeenCalled();

		findExisting.mockResolvedValueOnce(null).mockResolvedValue({ _id: postId });
		vi.spyOn(posts, 'insert').mockRejectedValue(
			new MongoServerError({ code: 11000, message: 'Duplicate' })
		);
		expect(
			await service.createReview(courseId.toHexString(), createReviewSchema.parse(request), author)
		).toEqual({
			kind: 'review-exists'
		});
		expect(events.publishPostCreated).not.toHaveBeenCalled();
	});

	it('edits only feedback and ratings without rechecking history or changing activity', async () => {
		const { service, reviews, posts, histories, events } = createService();
		vi.spyOn(reviews, 'findEditable').mockResolvedValue({});
		const updateOwned = vi.spyOn(reviews, 'updateOwned').mockResolvedValue(true);
		const published: PostDetail = {
			_id: postId,
			courseId,
			kind: 'review',
			authorId: new ObjectId(author.id),
			author: { username: 'alex_m', displayName: 'Alex M' },
			title: 'Updated review',
			bodyMarkdown: 'Updated feedback.',
			reviewData: { status: 'taking', term: attempt.term, workload: 2, wouldTakeAgain: true },
			replyCount: 0,
			acceptedReplyId: null,
			lockedAt: null,
			createdAt: new Date('2026-11-01'),
			lastActivityAt: new Date('2026-11-01'),
			editedAt: new Date('2026-11-14')
		};
		vi.spyOn(posts, 'findById').mockResolvedValue(published);
		const changes = {
			title: 'Updated review',
			bodyMarkdown: 'Updated feedback.',
			workload: 2,
			wouldTakeAgain: true
		};
		const result = await service.updateReview(
			postId.toHexString(),
			updateReviewSchema.parse({
				...changes,
				courseId: new ObjectId().toHexString(),
				status: 'took',
				term: null
			}),
			author
		);

		expect(updateOwned).toHaveBeenCalledWith(
			postId,
			new ObjectId(author.id),
			{ ...changes, images: [] },
			expect.any(Date),
			expect.anything()
		);
		expect(histories.findReviewAttempt).not.toHaveBeenCalled();
		expect(result).toMatchObject({
			kind: 'updated',
			post: {
				reviewData: published.reviewData,
				lastActivityAt: published.lastActivityAt.toISOString(),
				editedAt: expect.any(String)
			}
		});
		expect(events.publishPostEdited).toHaveBeenCalledWith({
			courseId: courseId.toHexString(),
			postId: postId.toHexString()
		});
	});

	it('returns not found when an edit does not match a published, owned review', async () => {
		const { service, reviews, posts, events } = createService();
		vi.spyOn(posts, 'findById').mockResolvedValue(null);
		const findEditable = vi.spyOn(reviews, 'findEditable');

		expect(
			await service.updateReview(postId.toHexString(), updateReviewSchema.parse(request), author)
		).toEqual({ kind: 'post-not-found' });
		expect(findEditable).not.toHaveBeenCalled();
		expect(events.publishPostEdited).not.toHaveBeenCalled();
	});

	it('rolls the edit back when the review stops being editable inside the transaction', async () => {
		const { service, reviews, posts, images, events } = createService();
		vi.spyOn(posts, 'findById').mockResolvedValue({
			_id: postId,
			courseId,
			kind: 'review',
			authorId: new ObjectId(author.id),
			author: { username: 'alex_m', displayName: 'Alex M' },
			title: 'A review',
			bodyMarkdown: 'Feedback.',
			reviewData: { status: 'taking', term: attempt.term, workload: 2, wouldTakeAgain: true },
			replyCount: 0,
			acceptedReplyId: null,
			lockedAt: null,
			createdAt: new Date('2026-11-01'),
			lastActivityAt: new Date('2026-11-01')
		});
		vi.spyOn(reviews, 'findEditable').mockResolvedValue({});
		vi.spyOn(reviews, 'updateOwned').mockResolvedValue(false);
		const deleteReleased = vi.spyOn(images, 'deleteReleasedImages');

		await expect(
			service.updateReview(postId.toHexString(), updateReviewSchema.parse(request), author)
		).resolves.toEqual({ kind: 'post-not-found' });
		// The transaction's callback threw, so the image changes it made don't commit.
		await expect(
			vi.mocked(mongoClientProvider.runInTransaction).mock.results[0].value
		).rejects.toThrow();
		expect(deleteReleased).not.toHaveBeenCalled();
		expect(events.publishPostEdited).not.toHaveBeenCalled();
	});

	it('publishes nothing when an attached image is no longer the author’s waiting upload', async () => {
		const { service, posts, images, reviews, events } = createService();
		vi.spyOn(images, 'attachImages').mockResolvedValue(null);
		const withImage = createReviewSchema.parse({
			...request,
			images: [{ imageId: new ObjectId().toHexString(), altText: 'Syllabus page' }]
		});

		expect(await service.createReview(courseId.toHexString(), withImage, author)).toEqual({
			kind: 'image-unavailable'
		});
		// A concurrent review by the same author claimed the image first.
		vi.spyOn(reviews, 'findByAuthor')
			.mockResolvedValueOnce(null)
			.mockResolvedValueOnce({ _id: postId, state: 'published' });
		expect(await service.createReview(courseId.toHexString(), withImage, author)).toEqual({
			kind: 'review-exists'
		});
		expect(posts.insert).not.toHaveBeenCalled();
		expect(events.publishPostCreated).not.toHaveBeenCalled();
	});

	it('exposes only the caller’s attempt fields and statistics in the review context', async () => {
		const { service, reviews, histories } = createService();
		vi.spyOn(reviews, 'getStatistics').mockResolvedValue({
			reviewCount: 0,
			averageWorkload: null,
			wouldTakeAgainPercentage: null
		});
		vi.spyOn(histories, 'findReviewAttempts').mockResolvedValue([attempt]);

		const context = await service.getCourseContext(courseId.toHexString(), author);
		expect(histories.findReviewAttempts).toHaveBeenCalledWith(new ObjectId(author.id), courseId);
		expect(context).toEqual({
			statistics: { reviewCount: 0, averageWorkload: null, wouldTakeAgainPercentage: null },
			ownReviewId: null,
			isOwnReviewRemoved: false,
			attempts: [{ id: entryId.toHexString(), status: 'taking', term: attempt.term }]
		});

		// A removed review stops the author from writing another; they may still delete it.
		vi.spyOn(reviews, 'findByAuthor').mockResolvedValue({ _id: postId, state: 'removed' });
		expect(await service.getCourseContext(courseId.toHexString(), author)).toMatchObject({
			ownReviewId: postId.toHexString(),
			isOwnReviewRemoved: true
		});
	});

	it('refuses publishing without a profile or an existing course', async () => {
		const { service, courses, posts } = createService();
		await expect(
			service.createReview(courseId.toHexString(), createReviewSchema.parse(request), {
				...author,
				profile: null
			})
		).rejects.toMatchObject({ code: 'onboarding-required' });
		vi.spyOn(courses, 'exists').mockResolvedValue(false);
		expect(
			await service.createReview(courseId.toHexString(), createReviewSchema.parse(request), author)
		).toEqual({
			kind: 'course-not-found'
		});
		expect(posts.insert).not.toHaveBeenCalled();
	});
});

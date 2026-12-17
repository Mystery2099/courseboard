import { ObjectId } from 'mongodb';
import {
	postIdSchema,
	POST_KINDS,
	type AcceptedReplyChangeResult,
	type ParsedCreatePostRequest,
	type ParsedUpdatePostRequest,
	type PostCreationResult,
	type PostDetailResponse,
	type PostListQuery,
	type PostListResponse,
	type PostUpdateResult,
	type ReviewListOrder
} from '#lib/contracts/PostContract.ts';
import { courseIdSchema } from '#lib/contracts/CourseCatalogContract.ts';
import type { ImageAttachment } from '#lib/contracts/ImageContract.ts';
import { AccessDeniedError, AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import { courseRepository, type CourseRepository } from '#lib/server/catalog/CourseRepository.ts';
import {
	contentEventPublisher,
	type ContentEventPublisher
} from '#lib/server/realtime/ContentEventPublisher.ts';
import { ImageUnavailableError } from '#lib/server/media/AttachedImage.ts';
import { imageService, type ImageService } from '#lib/server/media/ImageService.ts';
import { mentionService, MentionService } from '#lib/server/mentions/MentionService.ts';
import type { FixedWindowRateLimiter } from '#lib/server/limits/FixedWindowRateLimiter.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { profanityFilter, ProfanityFilter } from '#lib/server/profanity/ProfanityFilter.ts';
import { TimestampIdCursor } from '#lib/server/persistence/TimestampIdCursor.ts';
import type { ParsedRemovePostRequest } from '#lib/contracts/ModerationContract.ts';
import {
	courseModerationAccess,
	type CourseModerationAccess
} from '#lib/server/moderation/CourseModerationAccess.ts';
import type { ModerationActionDocument } from '#lib/server/moderation/ModerationAction.ts';
import {
	moderationActionRepository,
	type ModerationActionRepository
} from '#lib/server/moderation/ModerationActionRepository.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import type {
	PostDetail,
	PostDocument,
	PostOrderField,
	PostPagePosition,
	ReviewPageCriteria,
	StoredContentEdit
} from './Post.ts';
import { postCreationRateLimiter } from './ContentCreationRateLimits.ts';
import { postRepository, type PostRepository } from './PostRepository.ts';
import { PostResponseMapper } from './PostResponseMapper.ts';
import { replyRepository, type ReplyRepository } from './ReplyRepository.ts';
import { ReviewPageCursor } from './ReviewPageCursor.ts';
import { reviewRepository, type ReviewRepository } from './ReviewRepository.ts';

/**
 * Reads every post kind and publishes questions and discussions without requiring course history
 * or following. Reviews publish through ReviewService. Only a question's author chooses its accepted
 * reply and only an author deletes a post. The course's moderators and administrators lock and remove
 * threads.
 */
export class PostService {
	private static readonly PAGE_SIZE = 20;

	constructor(
		private readonly posts: PostRepository,
		private readonly replies: ReplyRepository,
		private readonly reviews: ReviewRepository,
		private readonly courses: CourseRepository,
		private readonly events: ContentEventPublisher,
		private readonly moderation: CourseModerationAccess,
		private readonly mentions: MentionService,
		private readonly images: ImageService,
		private readonly moderationActions: ModerationActionRepository,
		private readonly postsByAuthor: FixedWindowRateLimiter,
		private readonly wordFilter: ProfanityFilter
	) {}

	/** Returns null when the course doesn't exist or the id is malformed. */
	async listPosts(
		courseId: string,
		query: PostListQuery,
		actor: ApplicationUser | null
	): Promise<PostListResponse | null> {
		AccessPolicy.requireAdmittedUser(actor);
		const parsedCourseId = courseIdSchema.safeParse(courseId);
		if (!parsedCourseId.success) return null;
		const courseObjectId = new ObjectId(parsedCourseId.data);
		const { kind, filter, workload, wouldTakeAgain, after } = query;
		if (kind === 'review') {
			// The schema allows `unanswered` only with questions.
			const order = filter as ReviewListOrder;
			const [courseExists, reviewsPage] = await Promise.all([
				this.courses.exists(courseObjectId),
				this.listReviews({
					courseId: courseObjectId,
					order,
					workload: workload ?? null,
					wouldTakeAgain: wouldTakeAgain === undefined ? null : wouldTakeAgain === 'yes',
					after: after ? ReviewPageCursor.parse(order, after) : null
				})
			]);
			return courseExists ? reviewsPage : null;
		}

		const orderedBy: PostOrderField = filter === 'active' ? 'lastActivityAt' : 'createdAt';
		const pageSize = PostService.PAGE_SIZE;
		const [courseExists, posts] = await Promise.all([
			this.courses.exists(courseObjectId),
			this.posts.findPage(
				{
					courseId: courseObjectId,
					kinds: kind ? [kind] : POST_KINDS,
					orderedBy,
					onlyWithoutReplies: filter === 'unanswered',
					after: after ? PostService.toPagePosition(after) : null
				},
				pageSize + 1
			)
		]);
		if (!courseExists) return null;
		const page = posts.slice(0, pageSize);
		const lastPost = page.at(-1);
		return {
			posts: page.map(PostResponseMapper.toSummaryResponse),
			nextCursor:
				lastPost && posts.length > pageSize
					? TimestampIdCursor.format(lastPost[orderedBy], lastPost._id)
					: null
		};
	}

	async createPost(
		courseId: string,
		request: ParsedCreatePostRequest,
		actor: ApplicationUser | null
	): Promise<PostCreationResult> {
		const author = AccessPolicy.requireOnboardedUser(actor);
		const course = await this.findCourse(courseId);
		if (!course) return { kind: 'course-not-found' };
		await this.wordFilter.requireAllowed({
			plainTextFields: {
				title: request.title,
				...ProfanityFilter.imageDescriptionFields(request.images)
			},
			markdownFields: { bodyMarkdown: request.bodyMarkdown }
		});
		this.postsByAuthor.acquireOrThrow(author.id, 'too-many-posts');
		// Read before the insert, so a failed lookup can't fail a saved post and invite a duplicate retry.
		const authorCanModerate = await this.moderation.canModerate(author, course.courseId);
		const mentioned = await this.mentions.resolveMentions(request.bodyMarkdown, author);

		const now = new Date();
		const post: PostDocument = {
			_id: new ObjectId(),
			courseId: course.courseId,
			kind: request.kind,
			authorId: new ObjectId(author.id),
			title: request.title,
			bodyMarkdown: request.bodyMarkdown,
			replyCount: 0,
			acceptedReplyId: null,
			lockedAt: null,
			createdAt: now,
			lastActivityAt: now,
			state: 'published',
			...(mentioned.length > 0 && { mentions: mentioned })
		};
		if (request.images.length === 0) {
			await this.posts.insert(post);
		} else if (!(await this.insertWithImages(post, request.images))) {
			return { kind: 'image-unavailable' };
		}
		const courseIdText = post.courseId.toHexString();
		const postIdText = post._id.toHexString();
		this.events.publishPostCreated(
			{ courseId: courseIdText, postId: postIdText, kind: post.kind },
			author.id
		);
		this.mentions.announceMentions(
			mentioned,
			{ courseId: courseIdText, postId: postIdText, postKind: post.kind, replyId: null },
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
	 * Replaces the author's own question or discussion, with the same checks as publishing it but no
	 * rate limit. Images left out are deleted, and only newly mentioned people are notified. Another
	 * author's post and removed or deleted posts answer not found.
	 */
	async updatePost(
		postId: string,
		request: ParsedUpdatePostRequest,
		actor: ApplicationUser | null
	): Promise<PostUpdateResult> {
		const author = AccessPolicy.requireOnboardedUser(actor);
		const parsedPostId = postIdSchema.safeParse(postId);
		if (!parsedPostId.success) return { kind: 'post-not-found' };
		const postObjectId = new ObjectId(parsedPostId.data);
		const authorId = new ObjectId(author.id);
		const before = await this.posts.findById(postObjectId);
		if (!before || !before.authorId.equals(authorId) || before.kind === 'review') {
			return { kind: 'post-not-found' };
		}
		await this.wordFilter.requireAllowed({
			plainTextFields: {
				title: request.title,
				...ProfanityFilter.imageDescriptionFields(request.images)
			},
			markdownFields: { bodyMarkdown: request.bodyMarkdown }
		});
		const previousMentions = before.mentions ?? [];
		const resolvedMentions = await this.mentions.resolveEditedMentions(
			request.bodyMarkdown,
			author,
			previousMentions
		);
		// Read before the write, so a saved edit always gets its response.
		const authorCanModerate = await this.moderation.canModerate(author, before.courseId);

		// The transaction checks the post again, so a removal or deletion since the read above wins.
		let stored: StoredContentEdit | null;
		try {
			stored = await mongoClientProvider.runInTransaction(async (session) => {
				const current = await this.posts.findEditableThread(postObjectId, authorId, session);
				if (!current) return null;
				const mentions = MentionService.withoutUnlinked(
					resolvedMentions,
					previousMentions,
					current.mentions ?? []
				);
				const replacement = await this.images.replaceImages(
					current.images ?? [],
					request.images,
					authorId,
					{ postId: postObjectId, replyId: null },
					session
				);
				// Throwing aborts the transaction, so no new image stays claimed without the edit.
				if (!replacement) throw new ImageUnavailableError();
				const edit = {
					bodyMarkdown: request.bodyMarkdown,
					images: replacement.images,
					mentions,
					editedAt: new Date()
				};
				const isUpdated = await this.posts.updateOwnedThread(
					postObjectId,
					authorId,
					request.title,
					edit,
					session
				);
				return isUpdated ? { edit, releasedImages: replacement.releasedImages } : null;
			});
		} catch (cause) {
			if (cause instanceof ImageUnavailableError) return { kind: 'image-unavailable' };
			throw cause;
		}
		if (!stored) return { kind: 'post-not-found' };
		const { edit, releasedImages } = stored;
		void this.images
			.deleteReleasedImages(releasedImages)
			.catch((cause: unknown) => console.error("Couldn't delete an edited post's images:", cause));
		const courseIdText = before.courseId.toHexString();
		this.events.publishPostEdited({ courseId: courseIdText, postId: parsedPostId.data });
		this.mentions.announceMentions(
			MentionService.newlyMentioned(edit.mentions, previousMentions),
			{ courseId: courseIdText, postId: parsedPostId.data, postKind: before.kind, replyId: null },
			author.id
		);
		return {
			kind: 'updated',
			post: PostResponseMapper.toDetailResponse(
				{ ...before, ...edit, title: request.title },
				author,
				authorCanModerate
			)
		};
	}

	/** A deleted post comes back as its placeholder. Null when the post doesn't exist or was removed. */
	async getPost(postId: string, actor: ApplicationUser | null): Promise<PostDetailResponse | null> {
		const viewer = AccessPolicy.requireAdmittedUser(actor);
		const parsedPostId = postIdSchema.safeParse(postId);
		if (!parsedPostId.success) return null;
		const post = await this.posts.findReadableById(new ObjectId(parsedPostId.data));
		if (!post) return null;
		return PostResponseMapper.toDetailResponse(
			post,
			viewer,
			await this.moderation.canModerate(viewer, post.courseId)
		);
	}

	async chooseAcceptedReply(
		postId: string,
		replyId: string,
		actor: ApplicationUser | null
	): Promise<AcceptedReplyChangeResult> {
		return this.changeAcceptedReply(postId, new ObjectId(replyId), actor);
	}

	async clearAcceptedReply(
		postId: string,
		actor: ApplicationUser | null
	): Promise<AcceptedReplyChangeResult> {
		return this.changeAcceptedReply(postId, null, actor);
	}

	/** Locking stops new replies. Returns null when the post doesn't exist. */
	async setLocked(
		postId: string,
		isLocked: boolean,
		actor: ApplicationUser | null
	): Promise<PostDetailResponse | null> {
		const moderator = AccessPolicy.requireAdmittedUser(actor);
		const post = await this.findPost(postId);
		if (!post) return null;
		await this.moderation.requireModerator(moderator, post.courseId);
		// Locking again keeps the original time.
		const lockedAt = isLocked ? (post.lockedAt ?? new Date()) : null;
		const isChanged = await mongoClientProvider.runInTransaction(async (session) => {
			const beforeWrite = await this.posts.setLockedAt(post._id, lockedAt, session);
			if (!beforeWrite) return null;
			// Compared with the state the write replaced, so a lock committed since the read still counts.
			const changed = isLocked !== (beforeWrite.lockedAt !== null);
			if (changed) {
				await this.moderationActions.insert(
					PostService.postAction(isLocked ? 'post-locked' : 'post-unlocked', moderator, post),
					session
				);
			}
			return changed;
		});
		if (isChanged === null) return null;
		if (isChanged) {
			this.events.publishPostLockChanged({
				courseId: post.courseId.toHexString(),
				postId: post._id.toHexString()
			});
		}
		return PostResponseMapper.toDetailResponse({ ...post, lockedAt }, moderator, true);
	}

	/**
	 * Hides the post from feeds, search, statistics, and its own page, keeping it in the database, and
	 * records why in the moderation log. Returns false when the post doesn't exist or was already removed.
	 */
	async removePost(
		postId: string,
		{ reason, note }: ParsedRemovePostRequest,
		actor: ApplicationUser | null
	): Promise<boolean> {
		const moderator = AccessPolicy.requireAdmittedUser(actor);
		const post = await this.findPost(postId);
		if (!post) return false;
		await this.moderation.requireModerator(moderator, post.courseId);
		const action = { ...PostService.postAction('post-removed', moderator, post), reason, note };
		const isRemoved = await mongoClientProvider.runInTransaction(async (session) => {
			if (!(await this.posts.markRemoved(post._id, action.actorId, action.createdAt, session))) {
				return false;
			}
			await this.moderationActions.insert(action, session);
			return true;
		});
		if (isRemoved) {
			this.events.publishPostRemoved({
				courseId: post.courseId.toHexString(),
				postId: post._id.toHexString()
			});
		}
		return isRemoved;
	}

	/**
	 * Publishes a removed post again. Returns false when no removed post has that id, or, given
	 * `removedAt`, when the post was removed again since, so a stale request can't undo a later removal.
	 */
	async restorePost(
		postId: string,
		actor: ApplicationUser | null,
		removedAt?: Date
	): Promise<boolean> {
		const moderator = AccessPolicy.requireAdmittedUser(actor);
		const parsedPostId = postIdSchema.safeParse(postId);
		if (!parsedPostId.success) return false;
		const postObjectId = new ObjectId(parsedPostId.data);
		const post = await this.posts.findRemovedPostCourse(postObjectId);
		if (!post) return false;
		await this.moderation.requireModerator(moderator, post.courseId);
		return mongoClientProvider.runInTransaction(async (session) => {
			if (!(await this.posts.markRestored(postObjectId, session, removedAt))) return false;
			await this.moderationActions.insert(
				PostService.postAction('post-restored', moderator, {
					_id: postObjectId,
					courseId: post.courseId
				}),
				session
			);
			return true;
		});
	}

	/**
	 * Empties the author's own post, visible or removed, leaving a placeholder that keeps its replies.
	 * Feeds, search, and statistics drop it, and its images are deleted. A removal stays in the
	 * moderation log. Returns false when the post doesn't exist or was already deleted.
	 */
	async deletePost(postId: string, actor: ApplicationUser | null): Promise<boolean> {
		const author = AccessPolicy.requireAdmittedUser(actor);
		const parsedPostId = postIdSchema.safeParse(postId);
		if (!parsedPostId.success) return false;
		const postObjectId = new ObjectId(parsedPostId.data);
		const post = await this.posts.findDeletableAuthor(postObjectId);
		if (!post) return false;
		if (post.authorId.toHexString() !== author.id) {
			// Anyone else is told a removed post doesn't exist, as reading it would.
			if (post.state === 'removed') return false;
			throw new AccessDeniedError('forbidden', 'Only the author can delete this post.');
		}
		const deletedPost = await mongoClientProvider.runInTransaction(async (session) => {
			const beforeDeletion = await this.posts.markDeleted(
				postObjectId,
				post.authorId,
				new Date(),
				session
			);
			if (beforeDeletion) await this.images.releaseImages(beforeDeletion.images ?? [], session);
			return beforeDeletion;
		});
		if (!deletedPost) return false;
		// A removed post already left every list and open thread.
		if (deletedPost.state !== 'removed') {
			this.events.publishPostRemoved({
				courseId: deletedPost.courseId.toHexString(),
				postId: parsedPostId.data
			});
		}
		void this.images
			.deleteReleasedImages(deletedPost.images ?? [])
			.catch((cause: unknown) => console.error("Couldn't delete a deleted post's images:", cause));
		return true;
	}

	private static postAction(
		kind: ModerationActionDocument['kind'],
		moderator: ApplicationUser,
		post: Pick<PostDocument, '_id' | 'courseId'>
	): ModerationActionDocument {
		return {
			_id: new ObjectId(),
			kind,
			actorId: new ObjectId(moderator.id),
			courseId: post.courseId,
			postId: post._id,
			memberId: null,
			reason: null,
			note: null,
			createdAt: new Date()
		};
	}

	/** Claims the images and inserts the post together, or does neither. */
	private async insertWithImages(
		post: PostDocument,
		attachments: readonly ImageAttachment[]
	): Promise<boolean> {
		const session = mongoClientProvider.startSession();
		try {
			await session.withTransaction(async () => {
				const images = await this.images.attachImages(
					attachments,
					post.authorId,
					{ postId: post._id, replyId: null },
					session
				);
				// Throwing aborts the transaction, so no image stays claimed without its post.
				if (!images) throw new ImageUnavailableError();
				post.images = images;
				await this.posts.insert(post, session);
			});
			return true;
		} catch (cause) {
			if (cause instanceof ImageUnavailableError) return false;
			throw cause;
		} finally {
			await session.endSession();
		}
	}

	private async changeAcceptedReply(
		postId: string,
		replyId: ObjectId | null,
		actor: ApplicationUser | null
	): Promise<AcceptedReplyChangeResult> {
		const user = AccessPolicy.requireAdmittedUser(actor);
		const post = await this.findPost(postId);
		if (!post) return { kind: 'post-not-found' };
		if (post.kind !== 'question') return { kind: 'not-a-question' };
		if (post.authorId.toHexString() !== user.id) {
			throw new AccessDeniedError(
				'forbidden',
				'Only the person who asked can choose the accepted reply.'
			);
		}
		const failure = await mongoClientProvider.runInTransaction(async (session) => {
			if (replyId) {
				const placement = await this.replies.findPlacement(replyId, session);
				if (!placement?.postId.equals(post._id)) return 'reply-not-found' as const;
			}
			return (await this.posts.setAcceptedReply(post._id, post.authorId, replyId, session))
				? null
				: ('post-not-found' as const);
		});
		if (failure) return { kind: failure };
		return {
			kind: 'changed',
			post: PostResponseMapper.toDetailResponse(
				{ ...post, acceptedReplyId: replyId },
				user,
				await this.moderation.canModerate(user, post.courseId)
			)
		};
	}

	private async listReviews(criteria: ReviewPageCriteria): Promise<PostListResponse> {
		const pageSize = PostService.PAGE_SIZE;
		const reviews = await this.reviews.findPage(criteria, pageSize + 1);
		const page = reviews.slice(0, pageSize);
		const lastReview = page.at(-1);
		return {
			posts: page.map(PostResponseMapper.toSummaryResponse),
			nextCursor:
				lastReview && reviews.length > pageSize
					? ReviewPageCursor.format(criteria.order, lastReview)
					: null
		};
	}

	private async findPost(postId: string): Promise<PostDetail | null> {
		const parsedPostId = postIdSchema.safeParse(postId);
		return parsedPostId.success ? this.posts.findById(new ObjectId(parsedPostId.data)) : null;
	}

	private async findCourse(courseId: string): Promise<{ courseId: ObjectId } | null> {
		const parsedCourseId = courseIdSchema.safeParse(courseId);
		if (!parsedCourseId.success) return null;
		const courseObjectId = new ObjectId(parsedCourseId.data);
		return (await this.courses.exists(courseObjectId)) ? { courseId: courseObjectId } : null;
	}

	private static toPagePosition(cursor: string): PostPagePosition {
		const { at, id } = TimestampIdCursor.parse(cursor);
		return { orderedAt: at, postId: id };
	}
}

export const postService = new PostService(
	postRepository,
	replyRepository,
	reviewRepository,
	courseRepository,
	contentEventPublisher,
	courseModerationAccess,
	mentionService,
	imageService,
	moderationActionRepository,
	postCreationRateLimiter,
	profanityFilter
);

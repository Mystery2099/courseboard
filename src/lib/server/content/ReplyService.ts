import { ObjectId } from 'mongodb';
import { objectIdSchema } from '#lib/contracts/ApiContract.ts';
import {
	postIdSchema,
	type LinkedReplyResponse,
	type ParsedCreateReplyRequest,
	type ReplyCreationResult,
	type ReplyListQuery,
	type ReplyListResponse,
	type ReplyResponse
} from '#lib/contracts/PostContract.ts';
import { AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import { AttachedImageMapper, ImageUnavailableError } from '#lib/server/media/AttachedImage.ts';
import { imageService, type ImageService } from '#lib/server/media/ImageService.ts';
import { mentionService, type MentionService } from '#lib/server/mentions/MentionService.ts';
import type { FixedWindowRateLimiter } from '#lib/server/limits/FixedWindowRateLimiter.ts';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { MongoErrorClassifier } from '#lib/server/persistence/MongoErrorClassifier.ts';
import {
	contentEventPublisher,
	type ContentEventPublisher
} from '#lib/server/realtime/ContentEventPublisher.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { replyCreationRateLimiter } from './ContentCreationRateLimits.ts';
import { reactionRepository, type ReactionRepository } from './ReactionRepository.ts';
import { postRepository, type PostRepository } from './PostRepository.ts';
import type { ReplyDocument, ReplyWithAuthor } from './Reply.ts';
import { replyRepository, type ReplyRepository } from './ReplyRepository.ts';
import { profanityFilter, ProfanityFilter } from '#lib/server/profanity/ProfanityFilter.ts';

/** Replies to questions and discussions, nested one level at most. */
export class ReplyService {
	private static readonly PAGE_SIZE = 30;

	constructor(
		private readonly replies: ReplyRepository,
		private readonly posts: PostRepository,
		private readonly events: ContentEventPublisher,
		private readonly mentions: MentionService,
		private readonly images: ImageService,
		private readonly repliesByAuthor: FixedWindowRateLimiter,
		private readonly wordFilter: ProfanityFilter,
		private readonly reactions: ReactionRepository
	) {}

	/** Returns null when the post doesn't exist or the id is malformed. */
	async listReplies(
		postId: string,
		{ after }: ReplyListQuery,
		actor: ApplicationUser | null
	): Promise<ReplyListResponse | null> {
		const viewer = AccessPolicy.requireAdmittedUser(actor);
		const parsedPostId = postIdSchema.safeParse(postId);
		if (!parsedPostId.success) return null;
		const postObjectId = new ObjectId(parsedPostId.data);

		const pageSize = ReplyService.PAGE_SIZE;
		const [isReadable, replies] = await Promise.all([
			this.posts.isReadable(postObjectId),
			this.replies.findPage(postObjectId, after ? new ObjectId(after) : null, pageSize + 1)
		]);
		if (!isReadable) return null;
		const page = replies.slice(0, pageSize);
		const lastReply = page.at(-1);
		return {
			replies: page.map((reply) => ReplyService.toResponse(reply, viewer.id)),
			nextCursor: lastReply && replies.length > pageSize ? lastReply._id.toHexString() : null
		};
	}

	/**
	 * The reply a link points at and its top-level reply, read by id, so a link opens on a reply
	 * however far into the thread it is. Null when either isn't in this post or an id is malformed.
	 */
	async findLinkedReply(
		postId: string,
		replyId: string,
		actor: ApplicationUser | null
	): Promise<LinkedReplyResponse | null> {
		const viewer = AccessPolicy.requireAdmittedUser(actor);
		const parsedPostId = postIdSchema.safeParse(postId);
		const parsedReplyId = objectIdSchema.safeParse(replyId);
		if (!parsedPostId.success || !parsedReplyId.success) return null;
		const postObjectId = new ObjectId(parsedPostId.data);
		if (!(await this.posts.isReadable(postObjectId))) return null;

		const reply = await this.replies.findInPost(postObjectId, new ObjectId(parsedReplyId.data));
		if (!reply) return null;
		if (!reply.parentReplyId)
			return { reply: ReplyService.toResponse(reply, viewer.id), parentReply: null };
		const parentReply = await this.replies.findInPost(postObjectId, reply.parentReplyId);
		if (!parentReply) return null;
		return {
			reply: ReplyService.toResponse(reply, viewer.id),
			parentReply: ReplyService.toResponse(parentReply, viewer.id)
		};
	}

	/**
	 * Stores the reply and counts it on the post in one transaction, so the count and the thread's
	 * activity never disagree with the stored replies. A submission that was already stored is
	 * returned again instead of being written twice.
	 */
	async createReply(
		postId: string,
		request: ParsedCreateReplyRequest,
		actor: ApplicationUser | null
	): Promise<ReplyCreationResult> {
		const author = AccessPolicy.requireOnboardedUser(actor);
		const parsedPostId = postIdSchema.safeParse(postId);
		if (!parsedPostId.success) return { kind: 'post-not-found' };
		const postObjectId = new ObjectId(parsedPostId.data);
		const authorId = new ObjectId(author.id);

		const storedEarlier = await this.replies.findBySubmission(authorId, request.submissionId);
		if (storedEarlier)
			return { kind: 'created', reply: ReplyService.toResponse(storedEarlier, author.id) };

		const parentReplyId = request.parentReplyId ? new ObjectId(request.parentReplyId) : null;
		const post = await this.posts.findById(postObjectId);
		if (!post) return { kind: 'post-not-found' };
		if (post.lockedAt) {
			return this.refuseUnlessStored(authorId, request.submissionId, { kind: 'post-locked' });
		}

		await this.wordFilter.requireAllowed({
			plainTextFields: ProfanityFilter.imageDescriptionFields(request.images),
			markdownFields: { bodyMarkdown: request.bodyMarkdown }
		});
		// After the stored-submission check, so retrying a reply that was already stored isn't counted.
		try {
			this.repliesByAuthor.acquireOrThrow(author.id, 'too-many-replies');
		} catch (cause) {
			// A retry that overlapped its original request may find the reply stored by now.
			const stored = await this.replies.findBySubmission(authorId, request.submissionId);
			if (stored)
				return { kind: 'created', reply: ReplyService.toResponse(stored, authorId.toHexString()) };
			throw cause;
		}
		const mentioned = await this.mentions.resolveMentions(request.bodyMarkdown, author);
		const reply: ReplyDocument = {
			_id: new ObjectId(),
			postId: postObjectId,
			parentReplyId,
			authorId,
			bodyMarkdown: request.bodyMarkdown,
			submissionId: request.submissionId,
			createdAt: new Date(),
			...(mentioned.length > 0 && { mentions: mentioned })
		};
		// The unique submission index must exist before it can stop a duplicate.
		await DatabaseIndexInitializer.ensureIndexes();
		const session = mongoClientProvider.startSession();
		try {
			const result = await session.withTransaction(async () => {
				if (parentReplyId) {
					const parent = await this.replies.findPlacement(parentReplyId, session);
					if (!parent?.postId.equals(postObjectId) || parent.parentReplyId)
						return 'parent-reply-unavailable' as const;
				}
				if (!(await this.posts.recordReply(postObjectId, reply.createdAt, session)))
					return 'post-locked' as const;
				if (request.images.length > 0) {
					const images = await this.images.attachImages(
						request.images,
						authorId,
						{ postId: postObjectId, replyId: reply._id },
						session
					);
					// Throwing aborts the transaction, so no image stays claimed without its reply.
					if (!images) throw new ImageUnavailableError();
					reply.images = images;
				}
				await this.replies.insert(reply, session);
				return 'stored' as const;
			});
			if (result !== 'stored')
				return this.refuseUnlessStored(authorId, request.submissionId, { kind: result });
		} catch (cause) {
			// A concurrent request with the same submission may have claimed the images with its reply.
			if (cause instanceof ImageUnavailableError) {
				return this.refuseUnlessStored(authorId, request.submissionId, {
					kind: 'image-unavailable'
				});
			}
			if (!MongoErrorClassifier.isDuplicateKeyError(cause)) {
				throw cause;
			}
			// The same submission arrived twice at once; the other request stored it.
			const storedConcurrently = await this.replies.findBySubmission(
				authorId,
				request.submissionId
			);
			if (!storedConcurrently) throw cause;
			return { kind: 'created', reply: ReplyService.toResponse(storedConcurrently, author.id) };
		} finally {
			await session.endSession();
		}
		// Only a new insert is announced; the paths above that return a stored reply already were.
		const event = {
			courseId: post.courseId.toHexString(),
			postId: post._id.toHexString(),
			replyId: reply._id.toHexString()
		};
		this.events.publishReplyCreated(event, author.id);
		this.mentions.announceMentions(mentioned, { ...event, postKind: post.kind }, author.id);
		const { username, displayName } = author.profile;
		return {
			kind: 'created',
			reply: ReplyService.toResponse({ ...reply, author: { username, displayName } }, author.id)
		};
	}

	/**
	 * A concurrent request with the same submission may have stored the reply just before the
	 * refusal, so look once more before telling the client it wasn't sent.
	 */
	private async refuseUnlessStored(
		authorId: ObjectId,
		submissionId: string,
		refusal: ReplyCreationResult
	): Promise<ReplyCreationResult> {
		const stored = await this.replies.findBySubmission(authorId, submissionId);
		return stored
			? { kind: 'created', reply: ReplyService.toResponse(stored, authorId.toHexString()) }
			: refusal;
	}

	async deleteReply(
		postId: string,
		replyId: string,
		actor: ApplicationUser | null
	): Promise<boolean> {
		const author = AccessPolicy.requireAdmittedUser(actor);
		if (!postIdSchema.safeParse(postId).success || !objectIdSchema.safeParse(replyId).success)
			return false;
		const postObjectId = new ObjectId(postId);
		const replyObjectId = new ObjectId(replyId);
		const authorId = new ObjectId(author.id);
		const deleted = await mongoClientProvider.runInTransaction(async (session) => {
			const reply = await this.replies.markDeleted(postObjectId, replyObjectId, authorId, session);
			if (!reply) return null;
			const post = await this.posts.recordReplyDeletion(postObjectId, replyObjectId, session);
			await this.images.releaseImages(reply.images ?? [], session);
			await this.reactions.deleteForReply(postObjectId, replyObjectId, session);
			return { post, reply };
		});
		// A retry after a lost response succeeds without counting or publishing the deletion twice.
		if (!deleted) return this.replies.wasDeletedBy(postObjectId, replyObjectId, authorId);
		const { post, reply } = deleted;

		this.events.publishReplyDeleted(
			{
				courseId: post.courseId.toHexString(),
				postId: postObjectId.toHexString(),
				replyId: replyObjectId.toHexString()
			},
			[author.id, ...(reply.mentions ?? []).map((mention) => mention.userId.toHexString())],
			post.removedAt || post.state === 'removed' ? 'accounts-only' : 'course-and-accounts'
		);
		void this.images
			.deleteReleasedImages(reply.images ?? [])
			.catch((cause: unknown) => console.error("Couldn't delete released reply images:", cause));
		return true;
	}

	private static toResponse(reply: ReplyWithAuthor, viewerId: string): ReplyResponse {
		const isDeleted = reply.state === 'deleted';
		return {
			id: reply._id.toHexString(),
			isDeleted,
			viewerPermissions: { canDelete: !isDeleted && reply.authorId.toHexString() === viewerId },
			postId: reply.postId.toHexString(),
			parentReplyId: reply.parentReplyId?.toHexString() ?? null,
			author: reply.author,
			bodyMarkdown: reply.bodyMarkdown,
			mentionedUsernames: (reply.mentions ?? []).map((mentioned) => mentioned.username),
			images: AttachedImageMapper.toResponses(reply.images),
			createdAt: reply.createdAt.toISOString()
		};
	}
}

export const replyService = new ReplyService(
	replyRepository,
	postRepository,
	contentEventPublisher,
	mentionService,
	imageService,
	replyCreationRateLimiter,
	profanityFilter,
	reactionRepository
);

import { ObjectId } from 'mongodb';
import { objectIdSchema } from '#lib/contracts/ApiContract.ts';
import {
	postIdSchema,
	type LinkedReplyResponse,
	type ParsedCreateReplyRequest,
	type ParsedUpdateReplyRequest,
	type ReplyCreationResult,
	type ReplyListQuery,
	type ReplyListResponse,
	type ReplyResponse,
	type ReplyUpdateResult
} from '#lib/contracts/PostContract.ts';
import { AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import { AttachedImageMapper, ImageUnavailableError } from '#lib/server/media/AttachedImage.ts';
import { imageService, type ImageService } from '#lib/server/media/ImageService.ts';
import { mentionService, MentionService } from '#lib/server/mentions/MentionService.ts';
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
import type { StoredContentEdit } from './Post.ts';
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
			replies: page.map((reply) => ReplyService.toResponse(reply, viewer)),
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
		if (!reply.parentReplyId) {
			return { reply: ReplyService.toResponse(reply, viewer), parentReply: null };
		}
		const parentReply = await this.replies.findInPost(postObjectId, reply.parentReplyId);
		if (!parentReply) return null;
		return {
			reply: ReplyService.toResponse(reply, viewer),
			parentReply: ReplyService.toResponse(parentReply, viewer)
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
			return { kind: 'created', reply: ReplyService.toResponse(storedEarlier, author) };

		const parentReplyId = request.parentReplyId ? new ObjectId(request.parentReplyId) : null;
		const post = await this.posts.findById(postObjectId);
		if (!post) return { kind: 'post-not-found' };
		if (post.lockedAt) {
			return this.refuseUnlessStored(author, request.submissionId, { kind: 'post-locked' });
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
			if (stored) return { kind: 'created', reply: ReplyService.toResponse(stored, author) };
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
				return this.refuseUnlessStored(author, request.submissionId, { kind: result });
		} catch (cause) {
			// A concurrent request with the same submission may have claimed the images with its reply.
			if (cause instanceof ImageUnavailableError) {
				return this.refuseUnlessStored(author, request.submissionId, {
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
			return { kind: 'created', reply: ReplyService.toResponse(storedConcurrently, author) };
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
			reply: ReplyService.toResponse({ ...reply, author: { username, displayName } }, author)
		};
	}

	/**
	 * Replaces the author's own reply, with the same checks as sending it but no rate limit. Replies
	 * stay editable in locked threads and under a deleted post's placeholder, but not once a moderator
	 * removed the thread. Images left out are deleted, and only newly mentioned people are notified.
	 */
	async updateReply(
		postId: string,
		replyId: string,
		request: ParsedUpdateReplyRequest,
		actor: ApplicationUser | null
	): Promise<ReplyUpdateResult> {
		const author = AccessPolicy.requireOnboardedUser(actor);
		const parsedPostId = postIdSchema.safeParse(postId);
		const parsedReplyId = objectIdSchema.safeParse(replyId);
		if (!parsedPostId.success || !parsedReplyId.success) return { kind: 'reply-not-found' };
		const postObjectId = new ObjectId(parsedPostId.data);
		const replyObjectId = new ObjectId(parsedReplyId.data);
		const authorId = new ObjectId(author.id);
		const [post, before] = await Promise.all([
			this.posts.findReadableById(postObjectId),
			this.replies.findInPost(postObjectId, replyObjectId)
		]);
		if (!post || !before?.authorId.equals(authorId) || before.state === 'deleted')
			return { kind: 'reply-not-found' };
		await this.wordFilter.requireAllowed({
			plainTextFields: ProfanityFilter.imageDescriptionFields(request.images),
			markdownFields: { bodyMarkdown: request.bodyMarkdown }
		});
		const previousMentions = before.mentions ?? [];
		const resolvedMentions = await this.mentions.resolveEditedMentions(
			request.bodyMarkdown,
			author,
			previousMentions
		);

		let stored: StoredContentEdit | null;
		try {
			stored = await mongoClientProvider.runInTransaction(async (session) => {
				// Checked again in the transaction, so a removal committed since the read above stops it.
				if (!(await this.posts.isReadable(postObjectId, session))) return null;
				const current = await this.replies.findOwnedInPost(
					postObjectId,
					replyObjectId,
					authorId,
					session
				);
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
					{ postId: postObjectId, replyId: replyObjectId },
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
				const isUpdated = await this.replies.updateOwnedInPost(
					postObjectId,
					replyObjectId,
					authorId,
					edit,
					session
				);
				return isUpdated ? { edit, releasedImages: replacement.releasedImages } : null;
			});
		} catch (cause) {
			if (cause instanceof ImageUnavailableError) return { kind: 'image-unavailable' };
			throw cause;
		}
		if (!stored) return { kind: 'reply-not-found' };
		const { edit, releasedImages } = stored;
		void this.images
			.deleteReleasedImages(releasedImages)
			.catch((cause: unknown) => console.error("Couldn't delete an edited reply's images:", cause));
		const event = {
			courseId: post.courseId.toHexString(),
			postId: parsedPostId.data,
			replyId: parsedReplyId.data
		};
		this.events.publishReplyEdited(event);
		this.mentions.announceMentions(
			MentionService.newlyMentioned(edit.mentions, previousMentions),
			{ ...event, postKind: post.kind },
			author.id
		);
		return { kind: 'updated', reply: ReplyService.toResponse({ ...before, ...edit }, author) };
	}

	/**
	 * A concurrent request with the same submission may have stored the reply just before the
	 * refusal, so look once more before telling the client it wasn't sent.
	 */
	private async refuseUnlessStored(
		author: ApplicationUser,
		submissionId: string,
		refusal: ReplyCreationResult
	): Promise<ReplyCreationResult> {
		const stored = await this.replies.findBySubmission(new ObjectId(author.id), submissionId);
		return stored ? { kind: 'created', reply: ReplyService.toResponse(stored, author) } : refusal;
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

	/** Replies are only listed while their thread can be read, so their live author may change them. */
	private static toResponse(reply: ReplyWithAuthor, viewer: ApplicationUser): ReplyResponse {
		const isDeleted = reply.state === 'deleted';
		const isOwnLiveReply = !isDeleted && reply.authorId.toHexString() === viewer.id;
		return {
			id: reply._id.toHexString(),
			isDeleted,
			postId: reply.postId.toHexString(),
			parentReplyId: reply.parentReplyId?.toHexString() ?? null,
			author: reply.author,
			bodyMarkdown: reply.bodyMarkdown,
			mentionedUsernames: (reply.mentions ?? []).map((mentioned) => mentioned.username),
			images: AttachedImageMapper.toResponses(reply.images),
			createdAt: reply.createdAt.toISOString(),
			...(!isDeleted && reply.editedAt && { editedAt: reply.editedAt.toISOString() }),
			viewerPermissions: { canEdit: isOwnLiveReply, canDelete: isOwnLiveReply }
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

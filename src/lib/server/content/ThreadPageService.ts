import { ObjectId } from 'mongodb';
import { objectIdSchema } from '#lib/contracts/ApiContract.ts';
import { courseIdSchema } from '#lib/contracts/CourseCatalogContract.ts';
import {
	postIdSchema,
	type LinkedReplyResponse,
	type PostDetailResponse,
	type PostKind,
	type ReplyListResponse
} from '#lib/contracts/PostContract.ts';
import type { ThreadReactionsResponse } from '#lib/contracts/ReactionContract.ts';
import { AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import {
	courseModerationAccess,
	type CourseModerationAccess
} from '#lib/server/moderation/CourseModerationAccess.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { postRepository, type PostRepository } from './PostRepository.ts';
import { PostResponseMapper } from './PostResponseMapper.ts';
import { reactionRepository, type ReactionRepository } from './ReactionRepository.ts';
import { ReactionService } from './ReactionService.ts';
import { replyRepository, type ReplyRepository } from './ReplyRepository.ts';
import { ReplyService } from './ReplyService.ts';

export interface LoadedThread {
	post: PostDetailResponse;
	replies: ReplyListResponse;
	linkedReply: LinkedReplyResponse | null;
	/** Null on a review thread, which takes no reactions. */
	reactions: ThreadReactionsResponse | null;
}

/**
 * Loads every read-side piece of a thread page (post, first reply page, reactions, moderation
 * permission, and optional linked reply) in one parallel database round-trip instead of running
 * redundant post-readability checks across three separate services.
 */
export class ThreadPageService {
	constructor(
		private readonly posts: PostRepository,
		private readonly replies: ReplyRepository,
		private readonly reactions: ReactionRepository,
		private readonly moderation: CourseModerationAccess
	) {}

	/** Returns null when the post doesn't exist, was removed, or belongs to another course/channel. */
	async loadThread(
		courseId: string,
		postId: string,
		kind: PostKind,
		linkedReplyId: string | null,
		actor: ApplicationUser | null
	): Promise<LoadedThread | null> {
		const viewer = AccessPolicy.requireAdmittedUser(actor);
		const parsedCourseId = courseIdSchema.safeParse(courseId);
		const parsedPostId = postIdSchema.safeParse(postId);
		if (!parsedCourseId.success || !parsedPostId.success) return null;

		const courseObjectId = new ObjectId(parsedCourseId.data);
		const postObjectId = new ObjectId(parsedPostId.data);
		const viewerObjectId = new ObjectId(viewer.id);
		const parsedLinkedReplyId =
			linkedReplyId && objectIdSchema.safeParse(linkedReplyId).success
				? new ObjectId(linkedReplyId)
				: null;

		const pageSize = ReplyService.PAGE_SIZE;
		const [post, replyRows, reactionCounts, canModerate, linkedReplyRow] = await Promise.all([
			this.posts.findReadableById(postObjectId),
			this.replies.findPage(postObjectId, null, pageSize + 1),
			kind === 'review' ? null : this.reactions.countForThread(postObjectId, viewerObjectId),
			this.moderation.canModerate(viewer, courseObjectId),
			parsedLinkedReplyId ? this.replies.findInPost(postObjectId, parsedLinkedReplyId) : null
		]);

		if (!post || !post.courseId.equals(courseObjectId) || post.kind !== kind) {
			return null;
		}

		const firstPage = replyRows.slice(0, pageSize);
		const lastReply = firstPage.at(-1);
		const replies: ReplyListResponse = {
			replies: firstPage.map(ReplyService.toResponse),
			nextCursor: lastReply && replyRows.length > pageSize ? lastReply._id.toHexString() : null
		};

		let linkedReply: LinkedReplyResponse | null = null;
		if (linkedReplyRow) {
			if (!linkedReplyRow.parentReplyId) {
				linkedReply = { reply: ReplyService.toResponse(linkedReplyRow), parentReply: null };
			} else {
				const parentId = linkedReplyRow.parentReplyId;
				// Reuse the parent from the first page when already loaded, avoiding an extra round-trip.
				const parentRow =
					firstPage.find((row) => row._id.equals(parentId)) ??
					(await this.replies.findInPost(postObjectId, parentId));
				if (parentRow) {
					linkedReply = {
						reply: ReplyService.toResponse(linkedReplyRow),
						parentReply: ReplyService.toResponse(parentRow)
					};
				}
			}
		}

		return {
			post: PostResponseMapper.toDetailResponse(post, viewer, canModerate),
			replies,
			linkedReply,
			reactions: reactionCounts === null ? null : ReactionService.toResponse(reactionCounts)
		};
	}
}

export const threadPageService = new ThreadPageService(
	postRepository,
	replyRepository,
	reactionRepository,
	courseModerationAccess
);

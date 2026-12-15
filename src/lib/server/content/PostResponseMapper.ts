import type { PostDetailResponse, PostSummaryResponse } from '#lib/contracts/PostContract.ts';
import { AttachedImageMapper } from '#lib/server/media/AttachedImage.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import type { PostDetail, PostSummary } from './Post.ts';

/** Shared HTTP representations for general posts and reviews. */
export class PostResponseMapper {
	static toSummaryResponse(post: PostSummary): PostSummaryResponse {
		return {
			id: post._id.toHexString(),
			courseId: post.courseId.toHexString(),
			kind: post.kind,
			title: post.title,
			author: post.author,
			createdAt: post.createdAt.toISOString(),
			lastActivityAt: post.lastActivityAt.toISOString(),
			replyCount: post.replyCount,
			hasAcceptedReply: post.acceptedReplyId !== null,
			isLocked: post.lockedAt !== null,
			...(post.reviewData && { reviewData: post.reviewData }),
			...(post.editedAt && { editedAt: post.editedAt.toISOString() })
		};
	}

	/**
	 * `viewerCanModerate` comes from `CourseModerationAccess` for the post's course. Nobody can change
	 * a deleted post's placeholder.
	 */
	static toDetailResponse(
		post: PostDetail,
		viewer: ApplicationUser,
		viewerCanModerate: boolean
	): PostDetailResponse {
		const isDeleted = post.state === 'deleted';
		const isAuthor = post.authorId.toHexString() === viewer.id && !isDeleted;
		const canModerate = viewerCanModerate && !isDeleted;
		return {
			...PostResponseMapper.toSummaryResponse(post),
			isDeleted,
			bodyMarkdown: post.bodyMarkdown,
			mentionedUsernames: (post.mentions ?? []).map((mentioned) => mentioned.username),
			images: AttachedImageMapper.toResponses(post.images),
			acceptedReplyId: post.acceptedReplyId?.toHexString() ?? null,
			viewerPermissions: {
				canChooseAcceptedReply: post.kind === 'question' && isAuthor,
				canLock: canModerate,
				canRemove: canModerate,
				canEditReview: post.kind === 'review' && isAuthor,
				canEditPost: post.kind !== 'review' && isAuthor,
				canDelete: isAuthor
			}
		};
	}
}

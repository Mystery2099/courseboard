import type { PostDetailResponse } from '#lib/contracts/PostContract.ts';

export class PostPlaceholder {
	/** What the server returns for a deleted post, built from the copy on screen. */
	static ofDeleted(post: PostDetailResponse): PostDetailResponse {
		return {
			...post,
			isDeleted: true,
			reviewData: undefined,
			editedAt: undefined,
			title: '',
			bodyMarkdown: '',
			mentionedUsernames: [],
			images: [],
			viewerPermissions: {
				canChooseAcceptedReply: false,
				canLock: false,
				canRemove: false,
				canEditReview: false,
				canEditPost: false,
				canDelete: false
			}
		};
	}
}

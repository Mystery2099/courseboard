import { ApiRequest } from '#lib/client/ApiRequest.ts';
import { moderationEndpoints, type RemovePostRequest } from '#lib/contracts/ModerationContract.ts';
import {
	postEndpoints,
	type CreatePostRequest,
	type CreateReplyRequest,
	type PostDetailResponse,
	type PostKind,
	type PostListFilter,
	type PostListResponse,
	type LinkedReplyResponse,
	type ReplyListResponse,
	type ReplyResponse,
	type UpdatePostRequest,
	type UpdateReplyRequest
} from '#lib/contracts/PostContract.ts';

/** Narrows a review list; null keeps every value. */
export interface ReviewListFilters {
	workload: number | null;
	wouldTakeAgain: 'yes' | 'no' | null;
}

export const NO_REVIEW_FILTERS: ReviewListFilters = { workload: null, wouldTakeAgain: null };

/** Every key starts with `posts`, so one invalidation refreshes lists, threads, and replies. */
export const postQueryKeys = {
	all: ['posts'] as const,
	lists: (courseId: string) => [...postQueryKeys.all, 'list', courseId] as const,
	/** A null kind is the course overview, which lists every kind. */
	list: (
		courseId: string,
		kind: PostKind | null,
		filter: PostListFilter,
		reviewFilters: ReviewListFilters = NO_REVIEW_FILTERS
	) =>
		[
			...postQueryKeys.lists(courseId),
			kind ?? 'all',
			filter,
			reviewFilters.workload ?? 'any',
			reviewFilters.wouldTakeAgain ?? 'any'
		] as const,
	detail: (postId: string) => [...postQueryKeys.all, 'detail', postId] as const,
	replies: (postId: string) => [...postQueryKeys.all, 'replies', postId] as const
};

export class PostApiClient {
	static listPosts(
		courseId: string,
		kind: PostKind | null,
		filter: PostListFilter,
		after: string | null,
		reviewFilters: ReviewListFilters = NO_REVIEW_FILTERS
	): Promise<PostListResponse> {
		return ApiRequest.send(postEndpoints.listPosts, {
			params: { courseId },
			query: {
				filter,
				kind: kind ?? undefined,
				workload: reviewFilters.workload ?? undefined,
				wouldTakeAgain: reviewFilters.wouldTakeAgain ?? undefined,
				after: after ?? undefined
			}
		});
	}

	static createPost(courseId: string, request: CreatePostRequest): Promise<PostDetailResponse> {
		return ApiRequest.send(postEndpoints.createPost, { params: { courseId }, body: request });
	}

	static getPost(postId: string): Promise<PostDetailResponse> {
		return ApiRequest.send(postEndpoints.getPost, { params: { postId } });
	}

	static updatePost(postId: string, request: UpdatePostRequest): Promise<PostDetailResponse> {
		return ApiRequest.send(postEndpoints.updatePost, { params: { postId }, body: request });
	}

	static listReplies(postId: string, after: string | null): Promise<ReplyListResponse> {
		return ApiRequest.send(postEndpoints.listReplies, {
			params: { postId },
			query: { after: after ?? undefined }
		});
	}

	static getLinkedReply(postId: string, replyId: string): Promise<LinkedReplyResponse> {
		return ApiRequest.send(postEndpoints.getLinkedReply, { params: { postId, replyId } });
	}

	static deleteReply(postId: string, replyId: string): Promise<void> {
		return ApiRequest.send(postEndpoints.deleteReply, { params: { postId, replyId } });
	}

	static createReply(postId: string, request: CreateReplyRequest): Promise<ReplyResponse> {
		return ApiRequest.send(postEndpoints.createReply, { params: { postId }, body: request });
	}

	static updateReply(
		postId: string,
		replyId: string,
		request: UpdateReplyRequest
	): Promise<ReplyResponse> {
		return ApiRequest.send(postEndpoints.updateReply, {
			params: { postId, replyId },
			body: request
		});
	}

	static chooseAcceptedReply(postId: string, replyId: string): Promise<PostDetailResponse> {
		return ApiRequest.send(postEndpoints.chooseAcceptedReply, {
			params: { postId },
			body: { replyId }
		});
	}

	static clearAcceptedReply(postId: string): Promise<PostDetailResponse> {
		return ApiRequest.send(postEndpoints.clearAcceptedReply, { params: { postId } });
	}

	static lockPost(postId: string): Promise<PostDetailResponse> {
		return ApiRequest.send(postEndpoints.lockPost, { params: { postId } });
	}

	static unlockPost(postId: string): Promise<PostDetailResponse> {
		return ApiRequest.send(postEndpoints.unlockPost, { params: { postId } });
	}

	static removePost(postId: string, request: RemovePostRequest): Promise<void> {
		return ApiRequest.send(moderationEndpoints.removePost, { params: { postId }, body: request });
	}

	/** Deletes the caller's own post, leaving a placeholder with its replies. */
	static deletePost(postId: string): Promise<void> {
		return ApiRequest.send(postEndpoints.deletePost, { params: { postId } });
	}
}

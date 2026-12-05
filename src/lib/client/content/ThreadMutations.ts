import type { QueryClient } from '@tanstack/svelte-query';
import { PostApiClient, postQueryKeys } from '#lib/client/content/PostApiClient.ts';
import { PostPlaceholder } from '#lib/client/content/PostPlaceholder.ts';
import { reviewQueryKeys } from '#lib/client/content/ReviewApiClient.ts';
import type { RemovePostRequest } from '#lib/contracts/ModerationContract.ts';
import type { PostDetailResponse } from '#lib/contracts/PostContract.ts';

/** Changes one thread and refreshes the cached thread and the course lists that show it. */
export class ThreadMutations {
	constructor(
		private readonly queryClient: QueryClient,
		private readonly postId: string,
		private readonly courseId: string
	) {}

	/** Refetches the post, its replies, and the course lists, such as after a reply was sent. */
	refreshThread(): Promise<unknown> {
		return Promise.all([
			this.queryClient.invalidateQueries({ queryKey: postQueryKeys.detail(this.postId) }),
			this.queryClient.invalidateQueries({ queryKey: postQueryKeys.replies(this.postId) }),
			this.queryClient.invalidateQueries({ queryKey: postQueryKeys.lists(this.courseId) })
		]);
	}

	/** A null reply clears the accepted reply. */
	async setAcceptedReply(replyId: string | null): Promise<void> {
		this.showUpdatedPost(
			replyId
				? await PostApiClient.chooseAcceptedReply(this.postId, replyId)
				: await PostApiClient.clearAcceptedReply(this.postId)
		);
	}

	async setLocked(isLocked: boolean): Promise<void> {
		this.showUpdatedPost(
			isLocked
				? await PostApiClient.lockPost(this.postId)
				: await PostApiClient.unlockPost(this.postId)
		);
	}

	/**
	 * Runs `leaveThread` before forgetting the post, so an open thread doesn't refetch a post that is
	 * gone.
	 */
	async removePost(request: RemovePostRequest, leaveThread: () => Promise<void>): Promise<void> {
		await PostApiClient.removePost(this.postId, request);
		try {
			await leaveThread();
		} finally {
			this.queryClient.removeQueries({ queryKey: postQueryKeys.detail(this.postId) });
			void this.queryClient.invalidateQueries({ queryKey: postQueryKeys.lists(this.courseId) });
			void this.queryClient.invalidateQueries({ queryKey: reviewQueryKeys.context(this.courseId) });
		}
	}

	/** Shows the placeholder at once, so a failed refetch can't bring back the deleted post. */
	async deletePost(): Promise<void> {
		await PostApiClient.deletePost(this.postId);
		this.queryClient.setQueryData<PostDetailResponse>(
			postQueryKeys.detail(this.postId),
			(cached) => (cached ? PostPlaceholder.ofDeleted(cached) : cached)
		);
		await Promise.all([
			this.queryClient.invalidateQueries({ queryKey: postQueryKeys.detail(this.postId) }),
			this.queryClient.invalidateQueries({ queryKey: postQueryKeys.lists(this.courseId) }),
			this.queryClient.invalidateQueries({ queryKey: reviewQueryKeys.context(this.courseId) })
		]);
	}

	/** Shows the post as a change to it returned it, such as a saved review. */
	showUpdatedPost(updatedPost: PostDetailResponse): void {
		// A response read before the post was deleted must not bring its content back.
		this.queryClient.setQueryData<PostDetailResponse>(
			postQueryKeys.detail(this.postId),
			(cached) => (cached?.isDeleted ? cached : updatedPost)
		);
		// The response reflects the post as that request read it; refetch in case another change to
		// the thread landed in between.
		void this.queryClient.invalidateQueries({ queryKey: postQueryKeys.detail(this.postId) });
		void this.queryClient.invalidateQueries({
			queryKey: postQueryKeys.lists(updatedPost.courseId)
		});
	}
}

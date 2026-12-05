import type { InfiniteData, QueryClient } from '@tanstack/svelte-query';
import { profileActivityQueryKeys } from '#lib/client/profile/ProfileActivityApiClient.ts';
import type {
	ProfileActivityPageResponse,
	ProfilePostActivityResponse
} from '#lib/contracts/ProfileActivityContract.ts';

/** Keeps the cached profile activity in step with changes made from it. */
export class ProfileActivityMutations {
	constructor(private readonly queryClient: QueryClient) {}

	/**
	 * Drops the post at once, so a failed refetch can't offer to delete it again, and refreshes the
	 * list without waiting. Its list comes from its kind, not the open tab, which may have changed
	 * while the request ran.
	 */
	async forgetDeletedPost(post: ProfilePostActivityResponse): Promise<void> {
		const postId = post.id;
		const queryKey = profileActivityQueryKeys.list(post.kind === 'review' ? 'reviews' : 'posts');
		// A page still loading would otherwise write the post back.
		await this.queryClient.cancelQueries({ queryKey, exact: true });
		this.queryClient.setQueryData<InfiniteData<ProfileActivityPageResponse>>(queryKey, (cached) =>
			cached
				? {
						...cached,
						pages: cached.pages.map((page) =>
							page.type === 'replies'
								? page
								: { ...page, posts: page.posts.filter((listed) => listed.id !== postId) }
						)
					}
				: cached
		);
		void this.queryClient.invalidateQueries({ queryKey });
	}
}

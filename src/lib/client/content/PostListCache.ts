import type { InfiniteData } from '@tanstack/svelte-query';
import type { PostListResponse } from '#lib/contracts/PostContract.ts';

/** Edits to loaded post lists that don't need a refetch. */
export class PostListCache {
	/** Returns the same object when the post isn't loaded, so nothing re-renders. */
	static withoutPost(
		lists: InfiniteData<PostListResponse> | undefined,
		postId: string
	): InfiniteData<PostListResponse> | undefined {
		if (!lists?.pages.some((page) => page.posts.some((post) => post.id === postId))) return lists;
		return {
			...lists,
			pages: lists.pages.map((page) => ({
				...page,
				posts: page.posts.filter((post) => post.id !== postId)
			}))
		};
	}
}

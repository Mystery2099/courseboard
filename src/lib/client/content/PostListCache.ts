import type { InfiniteData } from '@tanstack/svelte-query';
import type { PostDetailResponse, PostListResponse } from '#lib/contracts/PostContract.ts';

/** Edits to loaded post lists that don't need a refetch. */
export class PostListCache {
	/** Returns the same object when the post isn't loaded, so nothing re-renders. */
	static withoutPost(
		lists: InfiniteData<PostListResponse> | undefined,
		postId: string
	): InfiniteData<PostListResponse> | undefined {
		if (!lists || !PostListCache.containsPost(lists, postId)) return lists;
		return {
			...lists,
			pages: lists.pages.map((page) => ({
				...page,
				posts: page.posts.filter((post) => post.id !== postId)
			}))
		};
	}

	static containsPost(lists: InfiniteData<PostListResponse> | undefined, postId: string): boolean {
		return lists?.pages.some((page) => page.posts.some((post) => post.id === postId)) ?? false;
	}

	/** Shows an edited post's new title in place. Returns the same object when it isn't loaded. */
	static withEditedPost(
		lists: InfiniteData<PostListResponse> | undefined,
		editedPost: PostDetailResponse
	): InfiniteData<PostListResponse> | undefined {
		if (!PostListCache.containsPost(lists, editedPost.id)) return lists;
		return (
			lists && {
				...lists,
				pages: lists.pages.map((page) => ({
					...page,
					posts: page.posts.map((post) =>
						post.id === editedPost.id
							? { ...post, title: editedPost.title, editedAt: editedPost.editedAt }
							: post
					)
				}))
			}
		);
	}
}

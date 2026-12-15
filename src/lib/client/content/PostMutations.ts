import type { QueryClient } from '@tanstack/svelte-query';
import { PostApiClient, postQueryKeys } from '#lib/client/content/PostApiClient.ts';
import type {
	CreatePostRequest,
	PostDetailResponse,
	UpdatePostRequest
} from '#lib/contracts/PostContract.ts';

/** Publishes and edits posts and refreshes the course's post lists. */
export class PostMutations {
	constructor(private readonly queryClient: QueryClient) {}

	/** `onStored` runs as soon as the server has the post, before the lists refresh. */
	async publishPost(
		courseId: string,
		request: CreatePostRequest,
		onStored: (post: PostDetailResponse) => void
	): Promise<PostDetailResponse> {
		const post = await PostApiClient.createPost(courseId, request);
		onStored(post);
		await this.queryClient.invalidateQueries({ queryKey: postQueryKeys.lists(courseId) });
		return post;
	}

	/** `onStored` runs as soon as the server has the edit; the thread then shows the returned post. */
	async updatePost(
		postId: string,
		request: UpdatePostRequest,
		onStored: (post: PostDetailResponse) => void
	): Promise<PostDetailResponse> {
		const post = await PostApiClient.updatePost(postId, request);
		onStored(post);
		return post;
	}
}

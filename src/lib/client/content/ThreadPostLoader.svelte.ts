import { createQuery, type DefinedCreateQueryResult } from '@tanstack/svelte-query';
import { ApiRequestError } from '#lib/client/ApiRequest.ts';
import type { PostDetailResponse } from '#lib/contracts/PostContract.ts';
import { PostApiClient, postQueryKeys } from './PostApiClient.ts';

/**
 * A thread's post, kept live, and whether it still takes replies. Create it while a component
 * initializes, since it uses that component's query client.
 */
export class ThreadPostLoader {
	readonly #postQuery: DefinedCreateQueryResult<PostDetailResponse>;

	readonly post = $derived.by(() => this.#postQuery.data);
	/** A refetch after a live removal answers 404; the thread stays readable but takes no replies. */
	readonly isRemoved = $derived.by(
		() => this.#postQuery.error instanceof ApiRequestError && this.#postQuery.error.status === 404
	);
	/** A deleted post stays as a placeholder with its replies, which nobody can add to or react to. */
	readonly isClosed = $derived(this.isRemoved || this.post.isDeleted);
	readonly acceptsReplies = $derived(!this.post.isLocked && !this.isClosed);

	/** The initial values are read live, so fresh server data for the same post seeds the query. */
	constructor(
		postId: string,
		initialPost: () => PostDetailResponse,
		initialLoadedAt: () => number
	) {
		this.#postQuery = createQuery(() => ({
			queryKey: postQueryKeys.detail(postId),
			queryFn: () => PostApiClient.getPost(postId),
			// A removed post stays removed, so asking again only delays the notice.
			retry: (failureCount, error) =>
				!(error instanceof ApiRequestError && error.status === 404) && failureCount < 3,
			initialData: initialPost(),
			initialDataUpdatedAt: initialLoadedAt()
		}));
	}
}

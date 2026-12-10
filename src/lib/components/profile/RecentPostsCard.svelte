<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { createInfiniteQuery } from '@tanstack/svelte-query';
	import { resolve } from '$app/paths';
	import {
		ProfileActivityApiClient,
		profileActivityQueryKeys
	} from '#lib/client/profile/ProfileActivityApiClient.ts';
	import { THREAD_KIND_LABELS, formatRelativeTime } from '#lib/client/content/PostPresentation.ts';
	import { THREAD_ROUTE_IDS } from '#lib/client/navigation/CourseChannel.ts';
	import type { ProfileActivityPageResponse } from '#lib/contracts/ProfileActivityContract.ts';

	const SHOWN_POST_COUNT = 3;
	const MAX_PAGES_SEARCHED_FOR_VISIBLE_POSTS = 5;

	// The Activity page's first page of posts, so both read one cache.
	const postsQuery = createInfiniteQuery(() => ({
		queryKey: profileActivityQueryKeys.list('posts'),
		queryFn: ({ pageParam }: { pageParam: string | null }) =>
			ProfileActivityApiClient.listOwnActivity('posts', pageParam),
		initialPageParam: null as string | null,
		getNextPageParam: (lastPage: ProfileActivityPageResponse) => lastPage.nextCursor,
		staleTime: 0
	}));

	const loadedPosts = $derived(
		(postsQuery.data?.pages ?? []).flatMap((page) => (page.type === 'replies' ? [] : page.posts))
	);
	const recentPosts = $derived(
		loadedPosts.filter((post) => !post.isRemoved).slice(0, SHOWN_POST_COUNT)
	);

	// Removed posts can crowd visible ones off the first page, so look a few pages further.
	$effect(() => {
		const pageCount = postsQuery.data?.pages.length ?? 0;
		if (
			pageCount > 0 &&
			pageCount < MAX_PAGES_SEARCHED_FOR_VISIBLE_POSTS &&
			recentPosts.length < SHOWN_POST_COUNT &&
			postsQuery.hasNextPage &&
			!postsQuery.isFetching &&
			!postsQuery.isError
		) {
			void postsQuery.fetchNextPage({ cancelRefetch: false });
		}
	});
</script>

<section
	aria-labelledby="recent-posts-heading"
	class="overflow-hidden rounded-card border bg-surface"
>
	<div class="flex flex-wrap items-baseline justify-between gap-x-3 px-4 pt-4">
		<h2 id="recent-posts-heading" class="text-lg font-semibold">{m.profile_recent_posts()}</h2>
		<a
			class="text-sm font-semibold text-primary underline-offset-2 hover:underline"
			href={resolve('/(app)/profile/activity')}>{m.profile_see_all_activity()}</a
		>
	</div>
	{#if postsQuery.isPending}
		<p class="px-4 pt-2 pb-4 text-sm text-on-surface-variant">{m.common_loading()}</p>
	{:else if postsQuery.isError && recentPosts.length === 0}
		<p class="px-4 pt-2 pb-4 text-sm text-error" role="alert">
			{m.profile_activity_load_failed()}
		</p>
	{:else if recentPosts.length === 0}
		<!-- Removed posts are still posts; they're listed on the Activity page instead. -->
		{#if loadedPosts.length === 0 && !postsQuery.hasNextPage}
			<p class="px-4 pt-2 pb-4 text-sm text-on-surface-variant">
				{m.profile_activity_no_posts()}
			</p>
		{/if}
	{:else}
		<ul class="mt-2 divide-y border-t">
			{#each recentPosts as post (post.id)}
				<li>
					<a
						href={resolve(THREAD_ROUTE_IDS[post.kind], {
							courseId: post.course.id,
							postId: post.id
						})}
						class="block list-row px-4 py-3 [--state-base:var(--surface)]"
					>
						<span class="block text-sm text-on-surface-variant">
							<span class="font-mono font-semibold text-primary">{post.course.code}</span>
							· {THREAD_KIND_LABELS[post.kind]()}
						</span>
						<span class="block font-semibold wrap-break-word">{post.title}</span>
						<time class="block text-sm text-on-surface-variant" datetime={post.createdAt}
							>{formatRelativeTime(post.createdAt)}</time
						>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</section>

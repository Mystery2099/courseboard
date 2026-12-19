<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import Check from 'lucide-svelte/icons/check';
	import ChevronLeft from 'lucide-svelte/icons/chevron-left';
	import SearchIcon from 'lucide-svelte/icons/search';
	import UsersRound from 'lucide-svelte/icons/users-round';
	import { MediaQuery } from 'svelte/reactivity';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import CourseMemberList from '#lib/components/course/CourseMemberList.svelte';
	import { DialogFocusReturn } from '#lib/client/focus/DialogFocusReturn.svelte.ts';
	import HistoryEntryEditorDialog from '#lib/components/history/HistoryEntryEditorDialog.svelte';
	import {
		COURSE_CHANNELS,
		COURSE_CHANNEL_ICONS,
		COURSE_CHANNEL_LABELS,
		COURSE_CHANNEL_ROUTE_IDS,
		findCourseChannel
	} from '#lib/client/navigation/CourseChannel.ts';
	import { CourseNavigationApiClient } from '#lib/client/catalog/CourseNavigationApiClient.ts';
	import { describeErrorCode } from '#lib/client/ErrorPresentation.ts';
	import { FormActionSubmission } from '#lib/client/FormActionSubmission.svelte.ts';
	import { untrack } from 'svelte';
	import { useQueryClient, type InfiniteData } from '@tanstack/svelte-query';
	import type { PostListResponse } from '#lib/contracts/PostContract.ts';
	import { PostListCache } from '#lib/client/content/PostListCache.ts';
	import { PostApiClient, postQueryKeys } from '#lib/client/content/PostApiClient.ts';
	import { reviewQueryKeys } from '#lib/client/content/ReviewApiClient.ts';
	import { reactionQueryKeys } from '#lib/client/content/ReactionApiClient.ts';
	import { getRealtimeConnectionAccessor } from '#lib/client/realtime/RealtimeConnectionContext.ts';
	import {
		CourseActivityNotices,
		setCourseActivityNotices
	} from '#lib/client/realtime/CourseActivityNotices.svelte.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	let isHistoryEditorOpen = $state(false);
	let isMemberDialogOpen = $state(false);
	const memberDialogFocusReturn = new DialogFocusReturn(() => isMemberDialogOpen);
	// The member column only exists from 1280px; below that the list loads when its dialog opens.
	const isWideLayout = new MediaQuery('min-width: 1280px');
	let wasAddedToHistory = $state(false);
	const historyCourse = $derived({
		id: data.course.id,
		code: data.course.code,
		title: data.course.title,
		institution: data.course.institution
	});

	const currentChannel = $derived(findCourseChannel(page.route.id));
	const isReadingThread = $derived(page.params.postId !== undefined);
	const isOverview = $derived(currentChannel === 'overview');

	const queryClient = useQueryClient();
	const getRealtimeConnection = getRealtimeConnectionAccessor();
	const courseActivityNotices = new CourseActivityNotices();
	setCourseActivityNotices(courseActivityNotices);

	// Derived, so reloading this course's data (after following it, say) keeps the subscription.
	const courseId = $derived(data.course.id);
	$effect(() => {
		const connection = getRealtimeConnection();
		untrack(() => courseActivityNotices.clear());
		if (!connection) return;
		return connection.subscribeToCourse(courseId, {
			onPostCreated: (event) => courseActivityNotices.recordPost(event),
			// Refetching the post swaps the reply composers; their drafts are kept per thread.
			// Lists aren't refetched, since that would also load the new posts a notice is holding back.
			onPostLockChanged: (event) =>
				void queryClient.invalidateQueries({ queryKey: postQueryKeys.detail(event.postId) }),
			// Drops the post from loaded lists without loading the new posts a notice is holding back.
			// An open thread refetches and learns the post is gone.
			onPostRemoved: async (event) => {
				// A list response already on its way would otherwise put the post back.
				await queryClient.cancelQueries({ queryKey: postQueryKeys.lists(event.courseId) });
				queryClient.setQueriesData<InfiniteData<PostListResponse>>(
					{ queryKey: postQueryKeys.lists(event.courseId) },
					(lists) => PostListCache.withoutPost(lists, event.postId)
				);
				void queryClient.invalidateQueries({ queryKey: postQueryKeys.detail(event.postId) });
				void queryClient.invalidateQueries({ queryKey: reviewQueryKeys.context(event.courseId) });
			},
			// An edit moves nothing, so loaded lists only take the new title, without loading the new
			// posts a notice is holding back.
			onPostEdited: async (event) => {
				// A detail request already on its way may predate this edit, so a fresh one replaces it.
				await queryClient.cancelQueries({ queryKey: postQueryKeys.detail(event.postId) });
				void queryClient.invalidateQueries({ queryKey: postQueryKeys.detail(event.postId) });
				const lists = queryClient.getQueriesData<InfiniteData<PostListResponse>>({
					queryKey: postQueryKeys.lists(event.courseId)
				});
				if (!lists.some(([, list]) => PostListCache.containsPost(list, event.postId))) return;
				const editedPost = await queryClient
					.fetchQuery({
						queryKey: postQueryKeys.detail(event.postId),
						queryFn: () => PostApiClient.getPost(event.postId)
					})
					.catch(() => null);
				if (!editedPost) return;
				queryClient.setQueriesData<InfiniteData<PostListResponse>>(
					{ queryKey: postQueryKeys.lists(event.courseId) },
					(list) => PostListCache.withEditedPost(list, editedPost)
				);
			},
			onReplyCreated: (event) => courseActivityNotices.recordReply(event),
			onReplyEdited: (event) =>
				void queryClient.invalidateQueries({ queryKey: postQueryKeys.replies(event.postId) }),
			// Counts change in place without moving anything, so they refresh without a notice.
			onReactionChanged: (event) =>
				void queryClient.invalidateQueries({ queryKey: reactionQueryKeys.thread(event.postId) }),
			// Catches up on anything sent before the room was joined. Only queries on screen refetch,
			// and the notices then clear themselves.
			onSubscribed: () => {
				courseActivityNotices.subscriptionVersion++;
				void queryClient.invalidateQueries({ queryKey: postQueryKeys.all });
				void queryClient.invalidateQueries({ queryKey: reviewQueryKeys.all });
			}
		});
	});

	// Recorded from the browser after the space renders, so hover preloads don't count as visits.
	$effect(() => {
		void CourseNavigationApiClient.recordVisit(data.course.id).catch(() => undefined);
	});
	// Stays on the current channel or thread; the action itself lives on Overview.
	// One per course, since this layout stays mounted: a late result stays with the course it was for.
	const followSubmission = $derived.by(() => {
		void data.course.id;
		return new FormActionSubmission({ updateOptions: { navigate: false } });
	});
	// Kept per course, since this layout stays mounted when moving between courses.
	let expandedDescriptionCourseId = $state<string | null>(null);
	const isDescriptionExpanded = $derived(expandedDescriptionCourseId === data.course.id);
	let isDescriptionTruncated = $state(false);

	/**
	 * Tracks whether the two-line description hides anything, so Show more appears only when needed.
	 * Measured only while clamped, so expanding doesn't remove the button that collapses it again.
	 */
	function measureDescriptionTruncation(element: HTMLElement) {
		const observer = new ResizeObserver(() => {
			if (!isDescriptionExpanded) {
				isDescriptionTruncated = element.scrollHeight > element.clientHeight;
			}
		});
		observer.observe(element);
		return () => observer.disconnect();
	}
	// Opens post search narrowed to this course, at its school so the course filter applies.
	const courseSearchUrl = $derived(
		`${resolve('/(app)/search')}?${new URLSearchParams({
			scope: 'posts',
			institutionId: data.course.institution.id,
			courseId: data.course.id
		})}`
	);
	const followActionUrl = $derived(
		`${resolve('/(app)/courses/[courseId]', { courseId: data.course.id })}?/${data.course.isFollowed ? 'unfollow' : 'follow'}`
	);
</script>

<svelte:head><title>{data.course.code} · {data.course.title}</title></svelte:head>

<!-- An icon on phones, named in text from tablet up, like Search beside it. -->
{#snippet memberListButton()}
	<Button
		variant="text"
		size="compact"
		class="relative min-h-8 after:absolute after:-inset-1.5 max-tablet:size-8 max-tablet:px-0"
		aria-haspopup="dialog"
		onclick={() => (isMemberDialogOpen = true)}
		><UsersRound size={20} /><span class="sr-only tablet:not-sr-only"
			>{m.course_members_title()}</span
		></Button
	>
{/snippet}

{#snippet courseActions()}
	<div class="flex flex-wrap gap-2">
		<form
			method="POST"
			action={followActionUrl}
			use:enhance={(input) => followSubmission.submit(input)}
		>
			<Button
				variant={data.course.isFollowed ? 'tonal' : 'filled'}
				size="compact"
				class="max-w-full whitespace-normal"
				type="submit"
				disabled={followSubmission.isPending}
				aria-busy={followSubmission.isPending}
			>
				{#if data.course.isFollowed}<Check size={18} />
					{m.course_space_following()}{:else}{m.course_space_follow()}{/if}
			</Button>
		</form>
		<Button
			variant="outlined"
			size="compact"
			class="max-w-full whitespace-normal"
			onclick={() => {
				wasAddedToHistory = false;
				isHistoryEditorOpen = true;
			}}>{m.course_space_add_to_history()}</Button
		>
	</div>
	{#if followSubmission.failureMessage}
		<p class="mt-2 text-sm text-error" role="alert">{followSubmission.failureMessage}</p>
	{:else if page.form?.followingError}
		<p class="mt-2 text-sm text-error" role="alert">
			{describeErrorCode(page.form.followingError)}
		</p>
	{/if}
	{#if wasAddedToHistory}
		<p class="mt-2 text-sm text-on-surface-variant" role="status">
			{m.course_space_added_to_history()}
		</p>
	{/if}
{/snippet}

<div class="desktop:flex">
	<nav
		aria-label={m.course_space_channels({ courseCode: data.course.code })}
		class="sticky top-0 hidden h-dvh w-[256px] shrink-0 overflow-x-hidden overflow-y-auto border-r bg-surface-sidebar [overflow-wrap:anywhere] desktop:block"
	>
		<!-- The course banner, like a community banner atop a chat app's channel list. -->
		<div class="bg-(image:--banner) px-[24px] pt-6 pb-5 text-on-rail">
			<p class="font-mono text-sm font-semibold">{data.course.code}</p>
			<p class="mt-0.5 font-heading text-xl leading-snug font-bold">{data.course.title}</p>
			<p class="mt-1 text-sm">{data.course.institution.name}</p>
		</div>
		<ul class="mt-3 flex flex-col gap-1 px-[12px]">
			{#each COURSE_CHANNELS as channel (channel)}
				{@const ChannelIcon = COURSE_CHANNEL_ICONS[channel]}
				<li>
					<a
						href={resolve(COURSE_CHANNEL_ROUTE_IDS[channel], { courseId: data.course.id })}
						aria-current={channel === currentChannel ? 'page' : undefined}
						class="flex min-h-11 items-center gap-[12px] rounded-xl navigation-item px-[12px]"
					>
						<ChannelIcon size={18} class="shrink-0" aria-hidden="true" />
						<span class="min-w-0">{COURSE_CHANNEL_LABELS[channel]()}</span>
					</a>
				</li>
			{/each}
		</ul>
		<div class="mx-[12px] mt-3 border-t pt-3">
			<!-- The path is resolved; only the search query is added to it. -->
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<a
				href={courseSearchUrl}
				class="flex min-h-11 items-center gap-[12px] rounded-xl navigation-item px-[12px]"
			>
				<SearchIcon size={18} class="shrink-0" aria-hidden="true" />
				<span class="min-w-0">{m.course_space_search()}</span>
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
			<!-- From 1280px the member column beside the posts takes its place. -->
			<button
				type="button"
				class="flex min-h-11 w-full items-center gap-[12px] rounded-xl navigation-item px-[12px] text-left wide:hidden"
				aria-haspopup="dialog"
				onclick={() => (isMemberDialogOpen = true)}
			>
				<UsersRound size={18} class="shrink-0" aria-hidden="true" />
				<span class="min-w-0">{m.course_members_title()}</span>
			</button>
		</div>
	</nav>

	<div class="min-w-0 flex-1">
		{#if isReadingThread && currentChannel}
			<!--
				Threads keep the course header small so the post comes first, as in the thread designs.
				Desktop drops it, since the sidebar already shows the course and the current channel.
			-->
			<header class="border-b bg-surface desktop:hidden">
				<div class="mx-auto flex max-w-3xl items-center gap-2 px-2 py-2 desktop:px-4">
					<Button
						variant="ghost"
						size="icon"
						href={resolve(COURSE_CHANNEL_ROUTE_IDS[currentChannel], { courseId: data.course.id })}
						aria-label={m.course_space_back_to_channel({
							channel: COURSE_CHANNEL_LABELS[currentChannel]()
						})}><ChevronLeft size={24} /></Button
					>
					<p class="min-w-0 flex-1 truncate">
						<span class="font-mono text-sm font-semibold text-primary">{data.course.code}</span>
						<span class="text-on-surface-variant">
							· {COURSE_CHANNEL_LABELS[currentChannel]()}</span
						>
					</p>
					<div class="pe-2">{@render memberListButton()}</div>
				</div>
			</header>
		{:else}
			<!--
				The sidebar banner already names the course on desktop, so there only Overview keeps a
				header, for the description and the course actions. Phones keep the name above the tabs.
			-->
			<header
				class={['bg-surface', isOverview ? 'border-b wide:border-b-0' : 'max-desktop:border-b']}
			>
				<div
					class={[
						'mx-auto max-w-3xl px-4 pt-5 pb-4',
						isOverview ? 'desktop:py-6 wide:p-0' : 'desktop:p-0'
					]}
				>
					<div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-2 desktop:hidden">
						<p
							class="min-w-0 font-mono text-sm font-semibold [overflow-wrap:anywhere] text-primary"
						>
							{data.course.code} · {data.course.institution.name}
						</p>
						<div class="flex items-center gap-3">
							<!--
								An icon on phones, so the header doesn't gain a row there. Drawn 32px tall with an
								invisible extension to a 44px target, so its focus ring never covers the text around it.
							-->
							<Button
								variant="text"
								size="compact"
								href={courseSearchUrl}
								class="relative min-h-8 after:absolute after:-inset-1.5 max-tablet:size-8 max-tablet:px-0"
								><SearchIcon size={20} /><span class="sr-only tablet:not-sr-only"
									>{m.course_space_search()}</span
								></Button
							>
							{@render memberListButton()}
						</div>
					</div>
					<h1 class="mt-1 text-2xl leading-tight font-bold desktop:sr-only">
						{data.course.title}
					</h1>
					{#if isOverview}
						<!-- From 1280px the About panel beside the posts holds these instead. -->
						<div class="wide:hidden">
							<!-- Keyed, so another course's description is measured afresh. -->
							{#key data.course.id}
								<p
									id="course-description"
									class={[
										'mt-2 text-on-surface-variant desktop:mt-0',
										!isDescriptionExpanded && 'line-clamp-2'
									]}
									{@attach measureDescriptionTruncation}
								>
									{data.course.description}
								</p>
							{/key}
							{#if isDescriptionTruncated || isDescriptionExpanded}
								<Button
									variant="text"
									size="compact"
									class="-my-2 -ms-2 px-2"
									aria-expanded={isDescriptionExpanded}
									aria-controls="course-description"
									onclick={() =>
										(expandedDescriptionCourseId = isDescriptionExpanded ? null : data.course.id)}
									>{isDescriptionExpanded
										? m.course_space_description_less()
										: m.course_space_description_more()}</Button
								>
							{/if}
							<div class="mt-3">{@render courseActions()}</div>
						</div>
					{/if}
					<!-- Underlined tabs, as in Teams, so all four channels fit across a phone. -->
					<nav
						aria-label={m.course_space_channels_short()}
						class="-mx-4 mt-3 -mb-4 grid grid-cols-4 desktop:hidden"
					>
						{#each COURSE_CHANNELS as channel (channel)}
							<a
								href={resolve(COURSE_CHANNEL_ROUTE_IDS[channel], { courseId: data.course.id })}
								aria-current={channel === currentChannel ? 'page' : undefined}
								class="relative flex min-h-12 items-center justify-center state-layer px-1 py-1 text-center text-sm font-semibold [overflow-wrap:anywhere] text-on-surface-variant transition-colors duration-150 focus-visible:-outline-offset-2 aria-[current=page]:font-bold aria-[current=page]:text-on-surface aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-3 aria-[current=page]:after:bottom-0 aria-[current=page]:after:h-[3px] aria-[current=page]:after:rounded-t-full aria-[current=page]:after:bg-indicator"
								>{COURSE_CHANNEL_LABELS[channel]()}</a
							>
						{/each}
					</nav>
				</div>
			</header>
		{/if}
		<!--
			From 1280px two cards sit beside the posts, About and then the members, like a chat app's
			member list. About comes before the feed in the page, so keyboard users reach the course
			actions first; the long member list comes after it.
		-->
		<div
			class="wide:mx-auto wide:grid wide:max-w-[70rem] wide:grid-cols-[minmax(0,1fr)_320px] wide:grid-rows-[auto_1fr] wide:gap-x-6 wide:px-4 min-[1600px]:max-w-[76rem] min-[1600px]:grid-cols-[minmax(0,1fr)_384px]"
		>
			<aside
				aria-labelledby="course-about-heading"
				class="hidden pt-4 wide:col-start-2 wide:row-start-1 wide:block"
			>
				<div class="rounded-card border bg-surface p-4">
					<h2 id="course-about-heading" class="text-lg font-bold">{m.course_space_about()}</h2>
					<!-- A long description scrolls by itself, so the buttons and Members stay close. -->
					<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
					<p
						class="mt-2 max-h-[30dvh] overflow-y-auto text-sm text-on-surface-variant"
						tabindex="0"
						role="region"
						aria-label={m.course_space_description()}
					>
						{data.course.description}
					</p>
					<div class="mt-4">{@render courseActions()}</div>
				</div>
			</aside>
			<!-- A thread fills the screen's height, so its reply bar rests at the bottom of a short one. -->
			<main
				class={[
					'mx-auto w-full max-w-3xl px-4 py-4 wide:col-start-1 wide:row-span-2 wide:row-start-1 wide:mx-0 wide:max-w-none wide:px-0',
					isReadingThread && 'desktop:flex desktop:min-h-dvh desktop:flex-col'
				]}
			>
				{@render children()}
			</main>
			<aside
				aria-labelledby="course-members-heading"
				class="hidden pt-4 pb-4 wide:col-start-2 wide:row-start-2 wide:block"
			>
				<!-- Stays in view while the posts scroll, and scrolls itself when the list is long. -->
				<div
					class="sticky top-4 max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-card border bg-surface p-4"
				>
					<h2 id="course-members-heading" class="mb-3 text-lg font-bold">
						{m.course_members_title()}
					</h2>
					{#if isWideLayout.current}
						<CourseMemberList courseId={data.course.id} />
					{/if}
				</div>
			</aside>
		</div>
	</div>
</div>

<Dialog.Root bind:open={isMemberDialogOpen}>
	<!-- Only the list scrolls, so the title and Close stay in reach of a long one. -->
	<Dialog.Content
		onCloseAutoFocus={memberDialogFocusReturn.restore}
		class="flex max-h-[90dvh] flex-col tablet:max-w-md"
	>
		<Dialog.Header class="pr-10">
			<Dialog.Title>{m.course_members_open({ courseCode: data.course.code })}</Dialog.Title>
		</Dialog.Header>
		<div class="-mx-6 min-h-0 overflow-y-auto px-6">
			<CourseMemberList courseId={data.course.id} />
		</div>
	</Dialog.Content>
</Dialog.Root>

<HistoryEntryEditorDialog
	bind:open={isHistoryEditorOpen}
	presetCourse={historyCourse}
	onSaved={() => (wasAddedToHistory = true)}
/>

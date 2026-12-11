<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Plus from 'lucide-svelte/icons/plus';
	import { describeRequestFailure } from '#lib/client/ErrorPresentation.ts';
	import type { PostListResponse, ThreadKind } from '#lib/contracts/PostContract.ts';
	import { THREAD_ROUTE_IDS } from '#lib/client/navigation/CourseChannel.ts';
	import type PostComposerDialogType from './PostComposerDialog.svelte';
	import PostList from './PostList.svelte';

	let {
		courseId,
		kind,
		initialPage,
		initialPageLoadedAt
	}: {
		courseId: string;
		kind: ThreadKind;
		initialPage: PostListResponse;
		initialPageLoadedAt: number;
	} = $props();

	let isComposerOpen = $state(false);
	let PostComposerDialog = $state<typeof PostComposerDialogType | null>(null);
	let composerLoadError = $state<string | null>(null);
	const isQuestionChannel = $derived(kind === 'question');

	function preloadComposer() {
		if (PostComposerDialog) return;
		void import('./PostComposerDialog.svelte')
			.then((module) => (PostComposerDialog = module.default))
			.catch(() => undefined);
	}

	async function openComposer() {
		composerLoadError = null;
		if (!PostComposerDialog) {
			try {
				const module = await import('./PostComposerDialog.svelte');
				PostComposerDialog = module.default;
			} catch (cause) {
				composerLoadError = describeRequestFailure(cause, m.error_unavailable);
				return;
			}
		}
		isComposerOpen = true;
	}
</script>

<div class="flex flex-wrap items-center justify-between gap-3">
	<h2 class="text-xl font-semibold">
		{isQuestionChannel ? m.course_channel_questions() : m.course_channel_discussion()}
	</h2>
	<Button
		variant="filled"
		size="compact"
		class="max-w-full whitespace-normal"
		onpointerenter={preloadComposer}
		onfocus={preloadComposer}
		onclick={openComposer}
		><Plus size={18} />
		{isQuestionChannel
			? m.post_composer_ask_question()
			: m.post_composer_start_discussion()}</Button
	>
</div>
{#if composerLoadError}
	<p class="mt-2 text-sm text-error" role="alert">{composerLoadError}</p>
{/if}

<PostList
	{courseId}
	{kind}
	{initialPage}
	{initialPageLoadedAt}
	emptyMessage={isQuestionChannel
		? m.thread_channel_questions_empty()
		: m.thread_channel_discussion_empty()}
/>

{#if PostComposerDialog}
	<PostComposerDialog
		bind:open={isComposerOpen}
		{courseId}
		{kind}
		onCreated={(post) => goto(resolve(THREAD_ROUTE_IDS[kind], { courseId, postId: post.id }))}
	/>
{/if}

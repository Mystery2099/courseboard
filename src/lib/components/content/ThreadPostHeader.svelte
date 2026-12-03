<script lang="ts">
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import Lock from 'lucide-svelte/icons/lock';
	import { describeRequestFailure } from '#lib/client/ErrorPresentation.ts';
	import type { PostDetailResponse } from '#lib/contracts/PostContract.ts';
	import { resolve } from '$app/paths';
	import type { ReactionCountResponse, ReactionEmoji } from '#lib/contracts/ReactionContract.ts';
	import ContentByline from './ContentByline.svelte';
	import MarkdownBody from './MarkdownBody.svelte';
	import ReactionBar from './ReactionBar.svelte';
	import ReviewFacts from './ReviewFacts.svelte';
	import ReviewForm from './ReviewForm.svelte';
	import ThreadKindBadge from './ThreadKindBadge.svelte';

	let {
		post,
		reactions,
		reactionError,
		isLockPending,
		isRemovePending,
		actionError,
		onToggleReaction,
		onToggleLock,
		onRemove,
		onReviewSaved
	}: {
		post: PostDetailResponse;
		/** Null on a review thread, which takes no reactions. */
		reactions: ReactionCountResponse[] | null;
		/** Why the last reaction toggle on the post failed, if it did. */
		reactionError: Error | null;
		isLockPending: boolean;
		isRemovePending: boolean;
		/** A failed lock, removal, or accepted-answer change. */
		actionError: Error | null;
		onToggleReaction: (emoji: ReactionEmoji, isAdding: boolean) => void;
		onToggleLock: () => void;
		onRemove: () => void;
		onReviewSaved: (updatedPost: PostDetailResponse) => void;
	} = $props();

	let isReviewEditorOpen = $state(false);
	let isConfirmingRemoval = $state(false);
	let keepPostButton = $state<HTMLButtonElement | null>(null);
</script>

<article>
	<div class="flex flex-wrap items-center gap-2">
		<ThreadKindBadge kind={post.kind} />
		{#if post.isLocked}
			<Badge variant="neutral"><Lock size={14} /> {m.post_badge_locked()}</Badge>
		{/if}
	</div>
	<!-- The thread is the page's subject, so its title is the page heading. -->
	<h1 class="mt-2 text-2xl leading-tight font-bold wrap-break-word desktop:text-headline">
		{post.title}
	</h1>
	<div class="mt-2"><ContentByline author={post.author} createdAt={post.createdAt} /></div>
	{#if post.editedAt}
		<p class="mt-1 text-sm text-on-surface-variant">
			<time datetime={post.editedAt}
				>{m.thread_edited({
					date: new Date(post.editedAt).toLocaleDateString(getLocale())
				})}</time
			>
		</p>
	{/if}
	{#if post.reviewData}
		<ReviewFacts review={post.reviewData} />
	{/if}
	<MarkdownBody
		class="mt-4 font-reading text-[17px] leading-[1.65] text-body desktop:text-lg desktop:leading-[1.7]"
		markdown={post.bodyMarkdown}
		mentionedUsernames={post.mentionedUsernames}
		topHeadingLevel={2}
	/>
	{#if post.images.length > 0}
		<div class="mt-4 flex flex-col gap-3">
			{#each post.images as image (image.id)}
				{@const contentPath = resolve('/api/images/[imageId]', { imageId: image.id })}
				<!-- Opens the full-size image, since the thread scales it down to fit. -->
				<a href={contentPath} target="_blank" rel="noopener" class="self-start">
					<img
						src={contentPath}
						alt={image.altText}
						width={image.width}
						height={image.height}
						loading="lazy"
						class="h-auto max-h-[70vh] w-auto max-w-full rounded-card border object-contain"
					/>
				</a>
			{/each}
		</div>
	{/if}
	{#if reactions}
		<div class="mt-3">
			<ReactionBar {reactions} onToggle={onToggleReaction} />
		</div>
	{/if}
	{#if reactionError}
		<p class="mt-2 text-sm text-error" role="alert">
			{describeRequestFailure(reactionError, m.reaction_failed)}
		</p>
	{/if}
	{#if post.viewerPermissions.canEditReview}
		<details bind:open={isReviewEditorOpen} class="group/disclosure mt-4 rounded-card border p-4">
			<summary
				class="-mx-3 flex min-h-11 items-center rounded-full state-layer-primary px-3 font-semibold text-primary transition-colors duration-150"
				>{m.thread_edit_review()}
				<ChevronDown
					size={20}
					class="ml-auto shrink-0 transition-transform duration-150 group-open/disclosure:rotate-180"
					aria-hidden="true"
				/></summary
			>
			{#if isReviewEditorOpen}
				<div class="mt-4">
					<ReviewForm
						courseId={post.courseId}
						editedReview={post}
						onSaved={(updatedPost) => {
							onReviewSaved(updatedPost);
							isReviewEditorOpen = false;
						}}
						onCancel={() => (isReviewEditorOpen = false)}
					/>
				</div>
			{/if}
		</details>
	{/if}
	{#if post.viewerPermissions.canLock || post.viewerPermissions.canRemove}
		<div class="mt-4 flex flex-wrap items-center gap-2">
			{#if post.viewerPermissions.canLock}
				<Button variant="outlined" size="compact" disabled={isLockPending} onclick={onToggleLock}
					>{post.isLocked ? m.thread_unlock() : m.thread_lock()}</Button
				>
			{/if}
			{#if post.viewerPermissions.canRemove}
				<!-- The trigger stays focusable while a removal runs, so the keyboard can't reopen it then. -->
				<AlertDialog.Root
					bind:open={
						() => isConfirmingRemoval, (open) => (isConfirmingRemoval = open && !isRemovePending)
					}
				>
					<AlertDialog.Trigger
						type="button"
						class={buttonVariants({ variant: 'destructive-text', size: 'compact' })}
						aria-disabled={isRemovePending}>{m.thread_remove_post()}</AlertDialog.Trigger
					>
					<AlertDialog.Content
						onOpenAutoFocus={(event) => {
							event.preventDefault();
							keepPostButton?.focus();
						}}
					>
						<AlertDialog.Header>
							<AlertDialog.Title>{m.thread_remove_post_confirm()}</AlertDialog.Title>
							<AlertDialog.Description>{m.thread_remove_post_explanation()}</AlertDialog.Description
							>
						</AlertDialog.Header>
						<AlertDialog.Footer>
							<!-- Cancel takes focus when the dialog opens, so Enter never removes by accident. -->
							<AlertDialog.Cancel bind:ref={keepPostButton}
								>{m.thread_keep_post()}</AlertDialog.Cancel
							>
							<AlertDialog.Action
								variant="destructive"
								disabled={isRemovePending}
								onclick={() => {
									// Action doesn't close the dialog, and a refusal must show on the page.
									isConfirmingRemoval = false;
									onRemove();
								}}>{m.thread_remove_post()}</AlertDialog.Action
							>
						</AlertDialog.Footer>
					</AlertDialog.Content>
				</AlertDialog.Root>
			{/if}
		</div>
	{/if}
	{#if actionError}
		<p class="mt-2 text-sm text-error" role="alert">
			{describeRequestFailure(actionError, m.thread_action_failed)}
		</p>
	{/if}
</article>

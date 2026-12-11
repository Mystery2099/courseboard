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
	import {
		REMOVAL_NOTE_MAX_LENGTH,
		REMOVAL_REASONS,
		type RemovalReason,
		type RemovePostRequest
	} from '#lib/contracts/ModerationContract.ts';
	import { REMOVAL_REASON_LABELS } from '#lib/client/moderation/ModerationLabels.ts';
	import type { ReactionCountResponse, ReactionEmoji } from '#lib/contracts/ReactionContract.ts';
	import AttachedImages from './AttachedImages.svelte';
	import ContentByline from './ContentByline.svelte';
	import MarkdownBody from './MarkdownBody.svelte';
	import ReactionBar from './ReactionBar.svelte';
	import ReviewFacts from './ReviewFacts.svelte';
	import type ReviewFormType from './ReviewForm.svelte';
	import ThreadKindBadge from './ThreadKindBadge.svelte';
	import { focusWhenDialogOpens } from '#lib/client/focus/DialogOpeningFocus.ts';

	let {
		post,
		isRemoved,
		reactions,
		reactionError,
		isLockPending,
		isRemovePending,
		isDeletePending,
		actionError,
		onToggleReaction,
		onToggleLock,
		onRemove,
		onDelete,
		onReviewSaved
	}: {
		post: PostDetailResponse;
		/** A moderator removed the post while it was open; it stays readable but can't be changed. */
		isRemoved: boolean;
		/** Null on a review thread, which takes no reactions. */
		reactions: ReactionCountResponse[] | null;
		/** Why the last reaction toggle on the post failed, if it did. */
		reactionError: Error | null;
		isLockPending: boolean;
		isRemovePending: boolean;
		isDeletePending: boolean;
		/** A failed lock, removal, deletion, or accepted-answer change. */
		actionError: Error | null;
		onToggleReaction: (emoji: ReactionEmoji, isAdding: boolean) => void;
		onToggleLock: () => void;
		onRemove: (request: RemovePostRequest) => void;
		onDelete: () => void;
		onReviewSaved: (updatedPost: PostDetailResponse) => void;
	} = $props();

	let isReviewEditorOpen = $state(false);
	let ReviewForm = $state<typeof ReviewFormType | null>(null);
	let reviewFormLoadError = $state<string | null>(null);
	function loadReviewForm(reportFailure = false) {
		if (ReviewForm) return;
		if (reportFailure) reviewFormLoadError = null;
		void import('./ReviewForm.svelte')
			.then((module) => {
				ReviewForm = module.default;
				reviewFormLoadError = null;
			})
			.catch((cause) => {
				if (reportFailure) reviewFormLoadError = describeRequestFailure(cause, m.error_unavailable);
			});
	}
	$effect(() => {
		if (isReviewEditorOpen) loadReviewForm(true);
	});
	let isConfirmingRemoval = $state(false);
	let isConfirmingDeletion = $state(false);
	let keepOwnPostButton = $state<HTMLButtonElement | null>(null);
	let keepPostButton = $state<HTMLButtonElement | null>(null);
	let removalReason = $state<RemovalReason | null>(null);
	let removalNote = $state('');
	let removalProblem = $state<string | null>(null);

	function confirmRemoval(): void {
		if (!removalReason) {
			removalProblem = m.thread_remove_post_reason_required();
			return;
		}
		const note = removalNote.trim();
		if (removalReason === 'other' && !note) {
			removalProblem = m.validation_removal_note_required();
			return;
		}
		// Action doesn't close the dialog, and a refusal must show on the page.
		isConfirmingRemoval = false;
		onRemove({ reason: removalReason, note: note || undefined });
	}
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
		{post.isDeleted ? m.post_deleted_title() : post.title}
	</h1>
	{#if !post.isDeleted}
		{@render publishedPost()}
	{/if}
	{#if actionError}
		<p class="mt-2 text-sm text-error" role="alert">
			{describeRequestFailure(actionError, m.thread_action_failed)}
		</p>
	{/if}
</article>

{#snippet publishedPost()}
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
	<AttachedImages class="mt-3" images={post.images} />
	{#if reactions && !isRemoved}
		<div class="mt-3">
			<ReactionBar {reactions} onToggle={onToggleReaction} />
		</div>
	{/if}
	{#if reactionError}
		<p class="mt-2 text-sm text-error" role="alert">
			{describeRequestFailure(reactionError, m.reaction_failed)}
		</p>
	{/if}
	{#if post.viewerPermissions.canEditReview && !isRemoved}
		<details bind:open={isReviewEditorOpen} class="group/disclosure mt-4 rounded-card border p-4">
			<summary
				onpointerenter={() => loadReviewForm()}
				onfocus={() => loadReviewForm()}
				class="-mx-3 flex min-h-11 items-center rounded-full state-layer-primary px-3 font-semibold text-primary transition-colors duration-150"
				>{m.thread_edit_review()}
				<ChevronDown
					size={20}
					class="ml-auto shrink-0 transition-transform duration-150 group-open/disclosure:rotate-180"
					aria-hidden="true"
				/></summary
			>
			{#if isReviewEditorOpen && ReviewForm}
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
			{:else if isReviewEditorOpen && reviewFormLoadError}
				<p class="mt-3 text-sm text-error" role="alert">
					{reviewFormLoadError}
					<button
						type="button"
						class="font-semibold underline underline-offset-2 hover:decoration-2"
						onclick={() => loadReviewForm(true)}>{m.common_try_again()}</button
					>
				</p>
			{/if}
		</details>
	{/if}
	{#if !isRemoved && (post.viewerPermissions.canLock || post.viewerPermissions.canRemove || post.viewerPermissions.canDelete)}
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
					<!-- The reasons make it taller than a small phone, so it scrolls within the screen. -->
					<AlertDialog.Content
						class="max-h-[calc(100dvh-2rem)] overflow-y-auto"
						onOpenAutoFocus={focusWhenDialogOpens(() => keepPostButton)}
					>
						<AlertDialog.Header>
							<AlertDialog.Title>{m.thread_remove_post_confirm()}</AlertDialog.Title>
							<AlertDialog.Description>{m.thread_remove_post_explanation()}</AlertDialog.Description
							>
						</AlertDialog.Header>
						<fieldset>
							<legend class="text-sm font-semibold">{m.thread_remove_post_reason()}</legend>
							<div class="mt-2 flex flex-col gap-1">
								{#each REMOVAL_REASONS as reason (reason)}
									<label class="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2">
										<input
											type="radio"
											name="removal-reason"
											value={reason}
											bind:group={removalReason}
											onchange={() => (removalProblem = null)}
										/>
										{REMOVAL_REASON_LABELS[reason]()}
									</label>
								{/each}
							</div>
						</fieldset>
						<label class="flex flex-col gap-1 text-sm">
							{removalReason === 'other'
								? m.thread_remove_post_note_required()
								: m.thread_remove_post_note()}
							<textarea
								class="min-h-20 rounded-field px-3 py-2 text-base"
								bind:value={removalNote}
								maxlength={REMOVAL_NOTE_MAX_LENGTH}
								oninput={() => (removalProblem = null)}
								aria-invalid={removalProblem ? 'true' : undefined}
								aria-describedby={removalProblem ? 'removal-problem' : undefined}></textarea>
						</label>
						{#if removalProblem}
							<p id="removal-problem" class="text-sm text-error" role="alert">{removalProblem}</p>
						{/if}
						<AlertDialog.Footer>
							<!-- Cancel takes focus when the dialog opens, so Enter never removes by accident. -->
							<AlertDialog.Cancel bind:ref={keepPostButton}
								>{m.thread_keep_post()}</AlertDialog.Cancel
							>
							<AlertDialog.Action
								variant="destructive"
								disabled={isRemovePending}
								onclick={confirmRemoval}>{m.thread_remove_post()}</AlertDialog.Action
							>
						</AlertDialog.Footer>
					</AlertDialog.Content>
				</AlertDialog.Root>
			{/if}
			{#if post.viewerPermissions.canDelete}
				<AlertDialog.Root
					bind:open={
						() => isConfirmingDeletion, (open) => (isConfirmingDeletion = open && !isDeletePending)
					}
				>
					<AlertDialog.Trigger
						type="button"
						class={buttonVariants({ variant: 'destructive-text', size: 'compact' })}
						aria-disabled={isDeletePending}>{m.thread_delete_post()}</AlertDialog.Trigger
					>
					<AlertDialog.Content onOpenAutoFocus={focusWhenDialogOpens(() => keepOwnPostButton)}>
						<AlertDialog.Header>
							<AlertDialog.Title>{m.thread_delete_post_confirm()}</AlertDialog.Title>
							<AlertDialog.Description
								>{post.kind === 'review'
									? m.thread_delete_review_explanation()
									: m.thread_delete_post_explanation()}</AlertDialog.Description
							>
						</AlertDialog.Header>
						<AlertDialog.Footer>
							<AlertDialog.Cancel bind:ref={keepOwnPostButton}
								>{m.thread_keep_post()}</AlertDialog.Cancel
							>
							<AlertDialog.Action
								variant="destructive"
								disabled={isDeletePending}
								onclick={() => {
									isConfirmingDeletion = false;
									onDelete();
								}}>{m.thread_delete_post()}</AlertDialog.Action
							>
						</AlertDialog.Footer>
					</AlertDialog.Content>
				</AlertDialog.Root>
			{/if}
		</div>
	{/if}
{/snippet}

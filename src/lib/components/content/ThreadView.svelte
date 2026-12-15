<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { ComposerDraftTarget } from '#lib/client/content/ComposerDrafts.svelte.ts';
	import { createMutation, useQueryClient } from '@tanstack/svelte-query';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { focusWhenDialogOpens } from '#lib/client/focus/DialogOpeningFocus.ts';
	import { getReplyDeletions } from '#lib/client/content/ReplyDeletions.svelte.ts';
	import { PostApiClient } from '#lib/client/content/PostApiClient.ts';
	import { onDestroy, untrack, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { navigating } from '$app/state';
	import CircleCheck from 'lucide-svelte/icons/circle-check';
	import type { RemovePostRequest } from '#lib/contracts/ModerationContract.ts';
	import { formatAuthorName, formatReplyCount } from '#lib/client/content/PostPresentation.ts';
	import {
		COURSE_CHANNEL_ROUTE_IDS,
		POST_KIND_CHANNELS,
		THREAD_ROUTE_IDS
	} from '#lib/client/navigation/CourseChannel.ts';
	import { ThreadMutations } from '#lib/client/content/ThreadMutations.ts';
	import { ReplySubmissionQueue } from '#lib/client/content/ReplySubmissionQueue.svelte.ts';
	import { getAccountLocalData } from '#lib/client/AccountLocalData.ts';
	import type {
		LinkedReplyResponse,
		PostDetailResponse,
		ReplyListResponse,
		ReplyResponse
	} from '#lib/contracts/PostContract.ts';
	import type { ThreadReactionsResponse } from '#lib/contracts/ReactionContract.ts';
	import { ThreadReactions } from '#lib/client/content/ThreadReactions.svelte.ts';
	import { ThreadPostLoader } from '#lib/client/content/ThreadPostLoader.svelte.ts';
	import { ThreadReplyLoader } from '#lib/client/content/ThreadReplyLoader.svelte.ts';
	import { NewReplyArrivals } from '#lib/client/content/NewReplyArrivals.svelte.ts';
	import { ReplyJumpNavigator } from '#lib/client/content/ReplyJumpNavigator.svelte.ts';
	import { ThreadReplyComposers } from '#lib/client/content/ThreadReplyComposers.svelte.ts';
	import { ReplyComposerSwapFocus } from '#lib/client/content/ReplyComposerSwapFocus.svelte.ts';
	import { ThreadReplyActions } from '#lib/client/content/ThreadReplyActions.svelte.ts';
	import { ReplyActionSheetHistory } from '#lib/client/content/ReplyActionSheetHistory.svelte.ts';
	import { ReplyElement } from '#lib/client/content/ReplyElement.ts';
	import PendingReplyCard from './PendingReplyCard.svelte';
	import ReplyCard from './ReplyCard.svelte';
	import ReplyEditor from './ReplyEditor.svelte';
	import ReplyActionSheet from './ReplyActionSheet.svelte';
	import DockedReplyComposer from './DockedReplyComposer.svelte';
	import ThreadPostHeader from './ThreadPostHeader.svelte';
	import NewActivityNotice from './NewActivityNotice.svelte';
	import LatestReplyJumpButton from './LatestReplyJumpButton.svelte';

	let {
		initialPost,
		courseCode,
		initialReplies,
		linkedReply,
		initialReactions,
		initialLoadedAt
	}: {
		initialPost: PostDetailResponse;
		/** Shown in the page title after the post's. */
		courseCode: string;
		initialReplies: ReplyListResponse;
		/** The reply the address links to, shown with its branch even before its page is loaded. */
		linkedReply: LinkedReplyResponse | null;
		/** Null on a review thread, which takes no reactions. */
		initialReactions: ThreadReactionsResponse | null;
		initialLoadedAt: number;
	} = $props();

	const queryClient = useQueryClient();
	const postId = untrack(() => initialPost.id);
	const courseId = untrack(() => initialPost.courseId);

	const postLoader = new ThreadPostLoader(
		postId,
		() => initialPost,
		() => initialLoadedAt
	);
	const post = $derived(postLoader.post);
	const isRemoved = $derived(postLoader.isRemoved);
	const isClosed = $derived(postLoader.isClosed);
	const acceptsReplies = $derived(postLoader.acceptsReplies);
	// Follows the live post, so a deleted title leaves the tab too.
	const pageTitle = $derived(
		`${post.isDeleted ? m.post_deleted_title() : post.title} · ${courseCode}`
	);
	const threadPath = $derived(resolve(THREAD_ROUTE_IDS[post.kind], { courseId, postId }));

	const replyLoader = new ThreadReplyLoader(
		courseId,
		postId,
		() => initialReplies,
		() => initialLoadedAt,
		() => linkedReply,
		() => submissionQueue.storedReplies
	);

	const threadReactions = new ThreadReactions(
		postId,
		untrack(() => initialReactions),
		untrack(() => initialLoadedAt)
	);
	const reactions = $derived(threadReactions.reactions);
	const reactionFailure = $derived(threadReactions.failure);

	const threadMutations = new ThreadMutations(queryClient, postId, courseId);
	const refreshThread = () => void threadMutations.refreshThread();
	const accountLocalData = getAccountLocalData();
	// A new queue for each account, so nobody sees or retries replies another account wrote here.
	const unconfirmedReplies = $derived(accountLocalData.unconfirmedReplies(postId));
	const submissionQueue = $derived(
		new ReplySubmissionQueue(postId, unconfirmedReplies, refreshThread, refreshThread)
	);
	// Waits for Clerk to confirm the account, so a session switched in another tab since the page
	// was rendered can't send this account's replies.
	$effect(() => {
		const queue = submissionQueue;
		if (accountLocalData.isConfirmedAccount(unconfirmedReplies.boundAccountId)) {
			untrack(() => queue.restoreUnconfirmed());
		}
	});

	const newReplyArrivals = new NewReplyArrivals(
		postId,
		replyLoader,
		() => submissionQueue.storedReplies
	);

	function pendingRepliesUnder(parentReplyId: string) {
		return submissionQueue.pendingReplies.filter(
			(pendingReply) => pendingReply.parentReplyId === parentReplyId
		);
	}
	const threadLevelPendingReplies = $derived(
		submissionQueue.pendingReplies.filter(
			(pendingReply) =>
				pendingReply.parentReplyId === null ||
				replyLoader.isUnderHiddenBranch(pendingReply.parentReplyId)
		)
	);

	const composers = new ThreadReplyComposers(postId, accountLocalData, () => submissionQueue);
	const replyTarget = $derived(composers.replyTarget);
	const composerSwapFocus = new ReplyComposerSwapFocus(postLoader, composers);

	const replyJumps = new ReplyJumpNavigator(replyLoader);
	const jumpableAcceptedReplyId = $derived(
		post.kind === 'question' && post.acceptedReplyId && !replyLoader.isDeleted(post.acceptedReplyId)
			? post.acceptedReplyId
			: null
	);
	let repliesList = $state<HTMLElement | null>(null);

	let isThreadOpen = true;
	onDestroy(() => (isThreadOpen = false));

	const acceptedReplyMutation = createMutation(() => ({
		mutationFn: (replyId: string | null) => threadMutations.setAcceptedReply(replyId)
	}));

	const lockMutation = createMutation(() => ({
		mutationFn: (isLocked: boolean) => threadMutations.setLocked(isLocked)
	}));

	const removeMutation = createMutation(() => ({
		mutationFn: (request: RemovePostRequest) =>
			threadMutations.removePost(request, async () => {
				// Someone who already went, or is going, elsewhere while the request ran stays there.
				if (isThreadOpen && !navigating.to) {
					await goto(
						resolve(COURSE_CHANNEL_ROUTE_IDS[POST_KIND_CHANNELS[post.kind]], { courseId })
					);
				}
			})
	}));

	// The thread stays open on the placeholder.
	const deleteMutation = createMutation(() => ({
		mutationFn: () => threadMutations.deletePost()
	}));

	const actionError = $derived(
		acceptedReplyMutation.error ??
			lockMutation.error ??
			removeMutation.error ??
			deleteMutation.error
	);

	/** The reply its author is editing in place; one at a time. */
	let editingReplyId = $state<string | null>(null);

	const deletions = getReplyDeletions();
	let deletingId = $state<string | null>(null);
	let deletionFocusTarget: HTMLElement | null = null;
	let keepButton = $state<HTMLButtonElement | null>(null);
	const deleteReplyMutation = createMutation(() => ({
		mutationFn: async (replyId: string) => {
			await PostApiClient.deleteReply(postId, replyId);
			// An unsaved edit would otherwise keep the deleted text in this browser.
			accountLocalData.composerDrafts.open(ComposerDraftTarget.replyEdit(replyId)).clear();
			deletions.record({ courseId, postId, replyId });
		},
		onSuccess: async (_, id) => {
			await tick();
			if (isThreadOpen && document.activeElement === document.body) ReplyElement.find(id)?.focus();
		}
	}));
	$effect(() => {
		if (actionSheet.isOpen && actionSheet.reply && replyLoader.isDeleted(actionSheet.reply.id))
			actionSheet.close();
		if (editingReplyId && replyLoader.isDeleted(editingReplyId)) editingReplyId = null;
	});
	const replyActions = new ThreadReplyActions(
		postLoader,
		replyLoader,
		composers,
		{
			get isPending() {
				return acceptedReplyMutation.isPending;
			},
			setAcceptedReply: (replyId) => acceptedReplyMutation.mutate(replyId)
		},
		{ startEditing: (replyId) => (editingReplyId = replyId) },
		() => threadPath,
		{
			get isPending() {
				return deleteReplyMutation.isPending;
			},
			confirm(id) {
				deleteReplyMutation.reset();
				deletionFocusTarget = ReplyElement.find(id);
				deletingId = id;
			}
		}
	);
	const actionSheet = new ReplyActionSheetHistory(() => threadPath);

	function parentAuthorName(reply: ReplyResponse): string | null {
		const parentReply = replyLoader.parentReplyOf(reply);
		return parentReply ? formatAuthorName(parentReply.author) : null;
	}
</script>

{#snippet replyCard(reply: ReplyResponse)}
	{#snippet editor()}
		<ReplyEditor
			{reply}
			onSave={async (request) =>
				replyLoader.showEditedReply(await threadMutations.updateReply(reply.id, request))}
			onClose={() => {
				// A slower save of another reply leaves the reply now being edited alone.
				if (editingReplyId !== reply.id) return;
				editingReplyId = null;
				ReplyElement.find(reply.id)?.focus();
			}}
		/>
	{/snippet}
	<ReplyCard
		{reply}
		isAccepted={!reply.isDeleted && reply.id === post.acceptedReplyId}
		isLinked={reply.id === linkedReply?.reply.id}
		actions={replyActions.actionsFor(reply)}
		reactions={reactions && !isClosed ? (reactions.replies[reply.id] ?? []) : null}
		reactionError={reactionFailure?.replyId === reply.id ? reactionFailure.error : null}
		copyNotice={replyActions.copyNotice?.replyId === reply.id
			? replyActions.copyNotice.message
			: ''}
		parentReplyAuthorName={parentAuthorName(reply)}
		onShowParentReply={() => reply.parentReplyId && ReplyElement.reveal(reply.parentReplyId)}
		onToggleReaction={(emoji, isAdding) => threadReactions.toggle(reply.id, emoji, isAdding)}
		onOpenActionSheet={(opener) => actionSheet.open(reply, opener)}
		editor={editingReplyId === reply.id && !isRemoved && !reply.isDeleted ? editor : undefined}
	/>
{/snippet}

<svelte:head><title>{pageTitle}</title></svelte:head>

<ThreadPostHeader
	{post}
	{isRemoved}
	reactions={reactions?.post ?? null}
	reactionError={reactionFailure && reactionFailure.replyId === null ? reactionFailure.error : null}
	isLockPending={lockMutation.isPending}
	isRemovePending={removeMutation.isPending}
	isDeletePending={deleteMutation.isPending}
	{actionError}
	onToggleReaction={(emoji, isAdding) => threadReactions.toggle(null, emoji, isAdding)}
	onToggleLock={() => lockMutation.mutate(!post.isLocked)}
	onRemove={(request) => removeMutation.mutate(request)}
	onDelete={() => deleteMutation.mutate()}
	onPostSaved={(updatedPost) => threadMutations.showUpdatedPost(updatedPost)}
/>

<section class="mt-8 desktop:grow" aria-labelledby="replies-heading">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h2 id="replies-heading" class="text-lg font-semibold">{formatReplyCount(post.replyCount)}</h2>
		{#if jumpableAcceptedReplyId}
			<Button
				variant="tonal"
				size="compact"
				class="max-w-full whitespace-normal"
				aria-disabled={replyJumps.loadingJump !== null}
				onclick={() =>
					jumpableAcceptedReplyId && replyJumps.jumpToAcceptedReply(jumpableAcceptedReplyId)}
				><CircleCheck aria-hidden="true" />{replyJumps.loadingJump !== null
					? m.common_loading()
					: m.thread_jump_to_accepted_answer()}</Button
			>
		{/if}
	</div>
	<LatestReplyJumpButton
		latestReply={replyLoader.latestRenderedReply}
		hasMoreReplyPages={replyLoader.hasNextPage}
		{repliesList}
		loadingJump={replyJumps.loadingJump}
		onJump={() => replyJumps.jumpToLatestReply()}
	/>
	<NewActivityNotice
		label={newReplyArrivals.newReplyIds.length > 0 && !newReplyArrivals.isShowingArrivedReplies
			? m.realtime_show_new_replies({ count: newReplyArrivals.newReplyIds.length })
			: ''}
		isShowing={newReplyArrivals.reveal.isShowing}
		onShow={() => newReplyArrivals.showNewReplies()}
	/>
	<p class="sr-only" aria-live="polite">{newReplyArrivals.announcement}</p>

	<p role="status" class="sr-only">
		{deleteReplyMutation.isSuccess ? m.thread_reply_deleted() : ''}
	</p>
	{#if deleteReplyMutation.error}<p role="alert" class="text-error">
			{m.thread_delete_reply_failed()}
		</p>{/if}
	<ul bind:this={repliesList} class="mt-3 flex flex-col gap-3">
		{#each replyLoader.replyBranches as branch (branch.reply.id)}
			<li>
				{@render replyCard(branch.reply)}
				<div class="mt-2 ml-4 flex flex-col gap-2 border-l-2 pl-4 empty:hidden">
					{#each branch.nestedReplies as nestedReply (nestedReply.id)}
						{@render replyCard(nestedReply)}
					{/each}
					{#each pendingRepliesUnder(branch.reply.id) as pendingReply (pendingReply.submissionId)}
						<PendingReplyCard
							{pendingReply}
							onRetry={() => submissionQueue.retry(pendingReply.submissionId)}
							onRetryWithoutImages={() =>
								submissionQueue.retryWithoutImages(pendingReply.submissionId)}
							onDiscard={() => submissionQueue.discard(pendingReply.submissionId)}
						/>
					{/each}
				</div>
			</li>
		{/each}
	</ul>

	{#if replyLoader.hasNextPage}
		<Button
			bind:ref={replyJumps.loadMoreRepliesButton}
			variant="outlined"
			size="compact"
			class="mt-3"
			disabled={replyLoader.isFetchingNextPage}
			onclick={() => replyLoader.fetchNextPage()}
			>{replyLoader.isFetchingNextPage ? m.common_loading() : m.thread_load_more_replies()}</Button
		>
	{/if}
	{#if replyLoader.hasLoadFailed}
		<p class="mt-2 text-sm text-error" role="alert">{m.thread_replies_load_failed()}</p>
	{/if}

	<div class="mt-3 flex flex-col gap-3 empty:hidden">
		{#each replyLoader.storedRepliesUnderHiddenBranches as reply (reply.id)}
			<!-- Its branch, where answers to it go, isn't loaded yet, so it offers no Reply. -->
			{@render replyCard(reply)}
		{/each}
		{#each threadLevelPendingReplies as pendingReply (pendingReply.submissionId)}
			<PendingReplyCard
				{pendingReply}
				onRetry={() => submissionQueue.retry(pendingReply.submissionId)}
				onRetryWithoutImages={() => submissionQueue.retryWithoutImages(pendingReply.submissionId)}
				onDiscard={() => submissionQueue.discard(pendingReply.submissionId)}
			/>
		{/each}
	</div>

	{#if isClosed}
		<p
			bind:this={composerSwapFocus.closedNotice}
			class="mt-6 rounded-2xl bg-surface-container p-4 text-sm"
			role="status"
			tabindex="-1"
		>
			{isRemoved ? m.thread_removed_notice() : m.thread_deleted_notice()}
		</p>
	{:else if post.isLocked}
		<p
			bind:this={composerSwapFocus.lockedNotice}
			class="mt-6 rounded-2xl bg-surface-container p-4 text-sm"
			role="status"
			tabindex="-1"
		>
			{m.thread_locked_notice()}
		</p>
	{/if}
</section>

{#if acceptsReplies}
	<DockedReplyComposer
		bind:this={composers.dockedReplyComposer}
		replyTargetName={replyTarget?.authorName ?? null}
		targetDeleted={!!replyTarget &&
			(replyLoader.isDeleted(replyTarget.replyId) ||
				replyLoader.isDeleted(replyTarget.parentReplyId))}
		draft={composers.branchReplyDraft ?? composers.threadReplyDraft}
		imageUploads={replyTarget ? composers.branchReplyImages : composers.threadReplyImages}
		onSubmit={composers.sendToReplyTarget}
		onClearReplyTarget={() => composers.clearReplyTarget()}
		onShowReplyTarget={(moveFocus) =>
			replyTarget && ReplyElement.reveal(replyTarget.replyId, moveFocus)}
	/>
{/if}

<AlertDialog.Root
	open={deletingId !== null}
	onOpenChange={(open) => {
		if (!open) deletingId = null;
	}}
>
	<AlertDialog.Content
		onOpenAutoFocus={focusWhenDialogOpens(() => keepButton)}
		onCloseAutoFocus={(event) => {
			if (deletionFocusTarget?.isConnected) {
				event.preventDefault();
				deletionFocusTarget.focus({ preventScroll: true });
			}
			deletionFocusTarget = null;
		}}
	>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.thread_delete_reply_confirm()}</AlertDialog.Title>
			<AlertDialog.Description>{m.thread_delete_reply_explanation()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel bind:ref={keepButton}>{m.thread_keep_reply()}</AlertDialog.Cancel>
			<AlertDialog.Action
				variant="destructive"
				onclick={() => {
					if (!deletingId) return;
					deleteReplyMutation.mutate(deletingId);
					deletingId = null;
				}}>{m.thread_delete_reply()}</AlertDialog.Action
			>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<ReplyActionSheet
	isOpen={actionSheet.isOpen}
	opener={actionSheet.opener}
	title={actionSheet.reply
		? m.thread_reply_by({ name: formatAuthorName(actionSheet.reply.author) })
		: ''}
	actions={actionSheet.reply ? replyActions.actionsFor(actionSheet.reply) : []}
	onClose={() => actionSheet.close()}
/>

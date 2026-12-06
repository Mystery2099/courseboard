<script lang="ts">
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { buttonVariants } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createMutation } from '@tanstack/svelte-query';
	import { tick } from 'svelte';
	import { describeRequestFailure } from '#lib/client/ErrorPresentation.ts';
	import { PostApiClient } from '#lib/client/content/PostApiClient.ts';
	import type { PostKind } from '#lib/contracts/PostContract.ts';
	import { focusWhenDialogOpens } from '#lib/client/focus/DialogOpeningFocus.ts';

	let {
		postId,
		kind,
		onDeleted,
		focusAfterDeletion
	}: {
		postId: string;
		kind: PostKind;
		/**
		 * Takes the post off whatever showed it and starts a refresh, resolving once it is off the screen's
		 * data rather than when the refresh ends, so focus can move at once.
		 */
		onDeleted: () => Promise<void>;
		/** Where keyboard focus goes once this control has gone with the post. */
		focusAfterDeletion: () => HTMLElement | null;
	} = $props();

	let isConfirming = $state(false);
	let keepButton = $state<HTMLButtonElement | null>(null);
	const deleteMutation = createMutation(() => ({
		mutationFn: () => PostApiClient.deletePost(postId),
		onSuccess: async () => {
			await onDeleted();
			await tick();
			if (document.activeElement === document.body) focusAfterDeletion()?.focus();
		}
	}));
</script>

<!-- A moderator's removal stays in the log and keeps a review as the author's one review. -->
<AlertDialog.Root
	bind:open={() => isConfirming, (open) => (isConfirming = open && !deleteMutation.isPending)}
>
	<AlertDialog.Trigger
		type="button"
		class={buttonVariants({ variant: 'destructive-text', size: 'compact' })}
		aria-disabled={deleteMutation.isPending}>{m.removed_post_delete()}</AlertDialog.Trigger
	>
	<AlertDialog.Content onOpenAutoFocus={focusWhenDialogOpens(() => keepButton)}>
		<AlertDialog.Header>
			<AlertDialog.Title
				>{kind === 'review'
					? m.removed_review_delete_confirm()
					: m.removed_post_delete_confirm()}</AlertDialog.Title
			>
			<AlertDialog.Description
				>{kind === 'review'
					? m.removed_review_delete_explanation()
					: m.removed_post_delete_explanation()}</AlertDialog.Description
			>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel bind:ref={keepButton}>{m.thread_keep_post()}</AlertDialog.Cancel>
			<AlertDialog.Action
				variant="destructive"
				disabled={deleteMutation.isPending}
				onclick={() => {
					isConfirming = false;
					deleteMutation.mutate();
				}}>{m.removed_post_delete()}</AlertDialog.Action
			>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
{#if deleteMutation.error}
	<p class="text-sm text-error" role="alert">
		{describeRequestFailure(deleteMutation.error, m.removed_post_delete_failed)}
	</p>
{/if}

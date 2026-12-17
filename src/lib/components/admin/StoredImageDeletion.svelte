<script lang="ts">
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { buttonVariants } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { invalidateAll } from '$app/navigation';
	import { createMutation } from '@tanstack/svelte-query';
	import { describeRequestFailure } from '#lib/client/ErrorPresentation.ts';
	import { focusWhenDialogOpens } from '#lib/client/focus/DialogOpeningFocus.ts';
	import { ImageAdministrationApiClient } from '#lib/client/media/ImageAdministrationApiClient.ts';

	/** Delete, after confirming, for one stored image on the administrator's image list. */
	let {
		imageId,
		accessibleLabel,
		attachedPostTitle,
		onSettled
	}: {
		imageId: string;
		accessibleLabel: string;
		/** Null when no post or reply holds the image. */
		attachedPostTitle: string | null;
		/**
		 * Runs once the page has reloaded, with null after a deletion or the refusal's message
		 * otherwise. The reload can drop this row, so the page shows the outcome.
		 */
		onSettled: (failureMessage: string | null) => void;
	} = $props();

	let isConfirming = $state(false);
	let cancelButton = $state<HTMLButtonElement | null>(null);
	/**
	 * The post title as the dialog opened with it. The list can reload while the dialog is open, and
	 * the confirmation must stand for what the administrator read.
	 */
	let confirmedPostTitle = $state<string | null>(null);

	const deletionMutation = createMutation(() => ({
		mutationFn: (seenPostTitle: string | null) =>
			ImageAdministrationApiClient.deleteStoredImage(
				imageId,
				seenPostTitle === null ? 'unattached' : 'attached'
			),
		// Usage and the list come from the server. A refusal may follow a partial deletion or a
		// change elsewhere, so the page reloads either way.
		onSettled: async (_result, error) => {
			await invalidateAll();
			onSettled(error ? describeRequestFailure(error, m.admin_images_delete_failed) : null);
		}
	}));
</script>

<!-- The trigger stays focusable while a deletion runs, so the keyboard can't reopen it then. -->
<AlertDialog.Root
	bind:open={
		() => isConfirming,
		(open) => {
			if (open && !isConfirming) confirmedPostTitle = attachedPostTitle;
			isConfirming = open && !deletionMutation.isPending;
		}
	}
>
	<AlertDialog.Trigger
		type="button"
		class={buttonVariants({ variant: 'destructive-text', size: 'compact' })}
		aria-label={accessibleLabel}
		aria-disabled={deletionMutation.isPending}>{m.admin_images_delete()}</AlertDialog.Trigger
	>
	<AlertDialog.Content onOpenAutoFocus={focusWhenDialogOpens(() => cancelButton)}>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.admin_images_delete_confirm()}</AlertDialog.Title>
			<AlertDialog.Description>
				{confirmedPostTitle === null
					? m.admin_images_delete_unattached_explanation()
					: m.admin_images_delete_attached_explanation({ title: confirmedPostTitle })}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel bind:ref={cancelButton}>{m.common_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				variant="destructive"
				disabled={deletionMutation.isPending}
				onclick={() => {
					// Action doesn't close the dialog, and a refusal must show on the page.
					isConfirming = false;
					deletionMutation.mutate(confirmedPostTitle);
				}}>{m.admin_images_delete()}</AlertDialog.Action
			>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

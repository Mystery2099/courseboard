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
		onDeleted
	}: {
		imageId: string;
		accessibleLabel: string;
		/** Null when no post or reply holds the image. */
		attachedPostTitle: string | null;
		onDeleted: () => void;
	} = $props();

	let isConfirming = $state(false);
	let cancelButton = $state<HTMLButtonElement | null>(null);

	const deletionMutation = createMutation(() => ({
		mutationFn: () => ImageAdministrationApiClient.deleteStoredImage(imageId),
		// Usage and the list come from the server, so the page reloads once the image is gone.
		onSuccess: async () => {
			await invalidateAll();
			onDeleted();
		}
	}));
</script>

<!-- The trigger stays focusable while a deletion runs, so the keyboard can't reopen it then. -->
<AlertDialog.Root
	bind:open={() => isConfirming, (open) => (isConfirming = open && !deletionMutation.isPending)}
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
				{attachedPostTitle === null
					? m.admin_images_delete_unattached_explanation()
					: m.admin_images_delete_attached_explanation({ title: attachedPostTitle })}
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
					deletionMutation.mutate();
				}}>{m.admin_images_delete()}</AlertDialog.Action
			>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
{#if deletionMutation.error}
	<p class="mt-1 text-sm text-error" role="alert">
		{describeRequestFailure(deletionMutation.error, m.admin_images_delete_failed)}
	</p>
{/if}

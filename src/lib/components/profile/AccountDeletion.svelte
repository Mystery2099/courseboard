<script lang="ts">
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createMutation } from '@tanstack/svelte-query';
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { useClerkContext } from 'svelte-clerk';
	import { describeRequestFailure } from '#lib/client/ErrorPresentation.ts';
	import { AccountApiClient } from '#lib/client/profile/AccountApiClient.ts';
	import { focusWhenDialogOpens } from '#lib/client/focus/DialogOpeningFocus.ts';

	let { rowClass }: { rowClass: string } = $props();

	const clerkContext = useClerkContext();
	let isConfirming = $state(false);
	let isDeletionConfirmed = false;
	let keepButton = $state<HTMLButtonElement | null>(null);
	let triggerButton = $state<HTMLButtonElement | null>(null);
	let progressMessage = $state<HTMLParagraphElement | null>(null);

	// The server deletes the Clerk identity too; signing out clears this browser's session and drafts.
	const deleteMutation = createMutation(() => ({
		mutationFn: () => AccountApiClient.deleteOwnAccount(),
		onSuccess: async () => {
			try {
				if (!clerkContext.clerk) throw new Error('Clerk is not loaded.');
				await clerkContext.clerk.signOut({ redirectUrl: resolve('/') });
			} catch {
				window.location.assign(resolve('/'));
			}
		}
	}));

	// The trigger is disabled while the request runs, so focus waits on the progress message and
	// returns once a failure has re-enabled it.
	$effect(() => {
		if (!deleteMutation.isError) return;
		void tick().then(() => triggerButton?.focus());
	});
</script>

<AlertDialog.Root
	bind:open={() => isConfirming, (open) => (isConfirming = open && !deleteMutation.isPending)}
>
	<AlertDialog.Trigger
		bind:ref={triggerButton}
		type="button"
		class="{rowClass} text-error"
		disabled={deleteMutation.isPending || deleteMutation.isSuccess}
	>
		<span class="min-w-0">
			<span class="block font-semibold">{m.settings_delete_account()}</span>
			<span class="block text-sm text-on-surface-variant">{m.settings_delete_account_hint()}</span>
		</span>
	</AlertDialog.Trigger>
	<AlertDialog.Content
		onOpenAutoFocus={focusWhenDialogOpens(() => keepButton)}
		onCloseAutoFocus={(event) => {
			if (!isDeletionConfirmed) return;
			isDeletionConfirmed = false;
			event.preventDefault();
			progressMessage?.focus();
		}}
	>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.settings_delete_account_confirm()}</AlertDialog.Title>
			<AlertDialog.Description class="flex flex-col gap-2">
				<span>{m.settings_delete_account_removed()}</span>
				<span>{m.settings_delete_account_retained()}</span>
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel bind:ref={keepButton}>{m.settings_keep_account()}</AlertDialog.Cancel>
			<AlertDialog.Action
				variant="destructive"
				disabled={deleteMutation.isPending}
				onclick={() => {
					isDeletionConfirmed = true;
					isConfirming = false;
					deleteMutation.mutate();
				}}>{m.settings_delete_account()}</AlertDialog.Action
			>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
<!-- Present from the start, so screen readers announce the progress once it appears. -->
<p
	bind:this={progressMessage}
	class="px-4 text-sm text-on-surface-variant outline-none"
	role="status"
	tabindex="-1"
>
	{#if deleteMutation.isPending || deleteMutation.isSuccess}
		<span class="block pb-3">{m.settings_deleting_account()}</span>
	{/if}
</p>
{#if deleteMutation.error}
	<p class="px-4 pb-3 text-sm text-error" role="alert">
		{describeRequestFailure(deleteMutation.error, m.settings_delete_account_failed)}
	</p>
{/if}

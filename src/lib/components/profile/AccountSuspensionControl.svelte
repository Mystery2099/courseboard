<script lang="ts">
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { invalidateAll } from '$app/navigation';
	import { createMutation } from '@tanstack/svelte-query';
	import { describeRequestFailure } from '#lib/client/ErrorPresentation.ts';
	import { AccountSuspensionApiClient } from '#lib/client/profile/AccountSuspensionApiClient.ts';
	import { focusWhenDialogOpens } from '#lib/client/focus/DialogOpeningFocus.ts';

	/** Shown to administrators on a member's profile only. */
	let {
		username,
		displayName,
		isSuspended
	}: { username: string; displayName: string; isSuspended: boolean } = $props();

	let isConfirmingSuspension = $state(false);
	let cancelButton = $state<HTMLButtonElement | null>(null);

	const suspensionMutation = createMutation(() => ({
		mutationFn: (shouldSuspend: boolean) =>
			shouldSuspend
				? AccountSuspensionApiClient.suspend(username)
				: AccountSuspensionApiClient.reinstate(username),
		// The page shows the status the server loaded, so it reloads once the change is saved.
		onSuccess: () => invalidateAll()
	}));
</script>

<section class="mx-4 mt-6 rounded-card border p-4 desktop:mx-8">
	{#if isSuspended}
		<p class="text-sm" role="status">{m.person_account_suspended()}</p>
		<Button
			variant="outlined"
			size="compact"
			class="mt-3"
			disabled={suspensionMutation.isPending}
			onclick={() => suspensionMutation.mutate(false)}>{m.person_reinstate_account()}</Button
		>
	{:else}
		<!-- The trigger stays focusable while a change runs, so the keyboard can't reopen it then. -->
		<AlertDialog.Root
			bind:open={
				() => isConfirmingSuspension,
				(open) => (isConfirmingSuspension = open && !suspensionMutation.isPending)
			}
		>
			<AlertDialog.Trigger
				type="button"
				class={buttonVariants({ variant: 'destructive-text', size: 'compact' })}
				aria-disabled={suspensionMutation.isPending}
				>{m.person_suspend_account()}</AlertDialog.Trigger
			>
			<AlertDialog.Content onOpenAutoFocus={focusWhenDialogOpens(() => cancelButton)}>
				<AlertDialog.Header>
					<AlertDialog.Title>{m.person_suspend_confirm({ displayName })}</AlertDialog.Title>
					<AlertDialog.Description>{m.person_suspend_explanation()}</AlertDialog.Description>
				</AlertDialog.Header>
				<AlertDialog.Footer>
					<AlertDialog.Cancel bind:ref={cancelButton}>{m.common_cancel()}</AlertDialog.Cancel>
					<AlertDialog.Action
						variant="destructive"
						disabled={suspensionMutation.isPending}
						onclick={() => {
							// Action doesn't close the dialog, and a refusal must show on the page.
							isConfirmingSuspension = false;
							suspensionMutation.mutate(true);
						}}>{m.person_suspend_account()}</AlertDialog.Action
					>
				</AlertDialog.Footer>
			</AlertDialog.Content>
		</AlertDialog.Root>
	{/if}
	{#if suspensionMutation.error}
		<p class="mt-2 text-sm text-error" role="alert">
			{describeRequestFailure(suspensionMutation.error, m.person_suspension_failed)}
		</p>
	{/if}
</section>

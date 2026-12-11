<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import { FormActionSubmission } from '#lib/client/FormActionSubmission.svelte.ts';
	import { describeErrorCode } from '#lib/client/ErrorPresentation.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { InvitationStatus } from '#lib/contracts/InvitationContract.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const adminFormSubmission = new FormActionSubmission({ updateOptions: { reset: true } });

	const dateFormatter = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium' });

	const INVITATION_STATUS_LABELS: Record<InvitationStatus, () => string> = {
		pending: m.invitation_status_pending,
		expired: m.invitation_status_expired,
		revoked: m.invitation_status_revoked,
		redeemed: m.invitation_status_redeemed
	};
</script>

<svelte:head><title>{m.admin_section_invitations()}</title></svelte:head>

<h1 class="text-headline font-bold">{m.admin_section_invitations()}</h1>
<p class="mt-2 text-sm text-on-surface-variant">
	{m.admin_invitations_explanation()}
</p>
{#if adminFormSubmission.failureMessage}
	<p class="mt-4 text-sm text-error" role="alert">{adminFormSubmission.failureMessage}</p>
{/if}

<form
	method="POST"
	action="?/create"
	use:enhance={adminFormSubmission.submit}
	class="mt-6 flex flex-wrap items-end gap-2"
>
	<label class="flex flex-col text-sm">
		{m.admin_invitations_email_address()}
		<input
			name="email"
			type="email"
			required
			autocomplete="off"
			class="mt-1 min-h-11 rounded-field px-3 text-base"
		/>
	</label>
	<!-- One submission at a time, so a revoke can't discard a new link that can't be shown again. -->
	<Button type="submit" variant="filled" size="compact" disabled={adminFormSubmission.isPending}
		>{m.admin_invitations_create()}</Button
	>
</form>
{#if adminFormSubmission.canShowResult && form?.createError}<p class="mt-2 text-sm" role="alert">
		{describeErrorCode(form.createError)}
	</p>{/if}
{#if form?.createdInvitation}
	<div class="mt-4 rounded-card border p-4 text-sm">
		<p>
			{m.admin_invitations_created({
				email: form.createdInvitation.email,
				expiresAt: dateFormatter.format(new Date(form.createdInvitation.expiresAt))
			})}
		</p>
		<input
			readonly
			value={form.createdInvitation.link}
			class="mt-2 min-h-11 w-full rounded-field px-3 font-mono text-sm"
			onfocus={(event) => event.currentTarget.select()}
		/>
		<Button
			variant="outlined"
			size="compact"
			class="mt-2"
			onclick={() => navigator.clipboard.writeText(form?.createdInvitation?.link ?? '')}
			>{m.admin_invitations_copy_link()}</Button
		>
	</div>
{/if}
{#if adminFormSubmission.canShowResult && form?.revokeError}<p class="mt-4 text-sm" role="alert">
		{describeErrorCode(form.revokeError)}
	</p>{/if}

<h2 class="mt-8 text-lg font-semibold">{m.admin_invitations_pending()}</h2>
<p class="text-sm text-on-surface-variant">{m.admin_invitations_pending_explanation()}</p>
{#if data.hasMorePendingInvitations}
	<p class="mt-2 text-sm" role="alert">
		{m.admin_invitations_pending_truncated({ count: data.pendingInvitations.length })}
	</p>
{/if}
<table class="mt-2 w-full text-left text-sm">
	<thead>
		<tr>
			<th scope="col" class="py-2">{m.admin_invitations_email()}</th>
			<th scope="col">{m.admin_invitations_created_at()}</th>
			<th scope="col">{m.admin_invitations_expires_at()}</th>
			<th scope="col"></th>
		</tr>
	</thead>
	<tbody>
		{#each data.pendingInvitations as invitation (invitation.id)}
			<tr class="border-t">
				<td class="py-2">{invitation.email}</td>
				<td>{dateFormatter.format(new Date(invitation.createdAt))}</td>
				<td>{dateFormatter.format(new Date(invitation.expiresAt))}</td>
				<td>
					<form method="POST" action="?/revoke" use:enhance={adminFormSubmission.submit}>
						<input type="hidden" name="invitationId" value={invitation.id} />
						<Button
							type="submit"
							variant="destructive-text"
							size="compact"
							disabled={adminFormSubmission.isPending}>{m.admin_invitations_revoke()}</Button
						>
					</form>
				</td>
			</tr>
		{:else}
			<tr
				><td colspan="4" class="py-2 text-on-surface-variant"
					>{m.admin_invitations_pending_empty()}</td
				></tr
			>
		{/each}
	</tbody>
</table>

<h2 class="mt-8 text-lg font-semibold">{m.admin_invitations_recent()}</h2>
<p class="text-sm text-on-surface-variant">{m.admin_invitations_recent_explanation()}</p>
<table class="mt-2 w-full text-left text-sm">
	<thead>
		<tr>
			<th scope="col" class="py-2">{m.admin_invitations_email()}</th>
			<th scope="col">{m.admin_invitations_status()}</th>
			<th scope="col">{m.admin_invitations_created_at()}</th>
			<th scope="col">{m.admin_invitations_expires_at()}</th>
		</tr>
	</thead>
	<tbody>
		{#each data.closedInvitations as invitation (invitation.id)}
			<tr class="border-t">
				<td class="py-2">{invitation.email}</td>
				<td>{INVITATION_STATUS_LABELS[invitation.status]()}</td>
				<td>{dateFormatter.format(new Date(invitation.createdAt))}</td>
				<td>{dateFormatter.format(new Date(invitation.expiresAt))}</td>
			</tr>
		{:else}
			<tr
				><td colspan="4" class="py-2 text-on-surface-variant"
					>{m.admin_invitations_recent_empty()}</td
				></tr
			>
		{/each}
	</tbody>
</table>

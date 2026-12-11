<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import { FormActionSubmission } from '#lib/client/FormActionSubmission.svelte.ts';
	import { resolve } from '$app/paths';
	import { describeErrorCode } from '#lib/client/ErrorPresentation.ts';
	import { THREAD_ROUTE_IDS } from '#lib/client/navigation/CourseChannel.ts';
	import {
		MODERATION_ACTION_LABELS,
		REMOVAL_REASON_LABELS
	} from '#lib/client/moderation/ModerationLabels.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { ModerationActionResponse } from '#lib/contracts/ModerationContract.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const adminFormSubmission = new FormActionSubmission({ updateOptions: { reset: true } });

	const dateFormatter = new Intl.DateTimeFormat(getLocale(), {
		dateStyle: 'medium',
		timeStyle: 'short'
	});

	/** Only the newest removal of a post that is still removed offers Restore. */
	const restorableActionIds = $derived(
		data.actions
			.filter(
				(action, index, actions) =>
					action.kind === 'post-removed' &&
					action.post?.isRemoved &&
					actions.findIndex(
						(other) => other.kind === 'post-removed' && other.post?.id === action.post?.id
					) === index
			)
			.map((action) => action.id)
	);

	/** A post its author deleted has no title left; its removal stays in the log. */
	function postTitle(post: NonNullable<ModerationActionResponse['post']>): string {
		return post.isDeleted ? m.post_deleted_title() : post.title;
	}
</script>

<svelte:head><title>{m.admin_section_moderation_log()}</title></svelte:head>

<h1 class="text-headline font-bold">{m.admin_section_moderation_log()}</h1>
<p class="mt-2 text-sm text-on-surface-variant">{m.admin_moderation_log_explanation()}</p>
{#if adminFormSubmission.failureMessage}
	<p class="mt-4 text-sm text-error" role="alert">{adminFormSubmission.failureMessage}</p>
{/if}

{#if adminFormSubmission.canShowResult && form?.restoreError}
	<p class="mt-4 text-sm text-error" role="alert">{describeErrorCode(form.restoreError)}</p>
{/if}
{#if adminFormSubmission.canShowResult && form?.restoredPostId}
	<p class="mt-4 text-sm" role="status">{m.admin_moderation_log_restored()}</p>
{/if}
{#if data.hasMoreActions}
	<p class="mt-4 text-sm" role="status">
		{m.admin_moderation_log_truncated({ count: data.actions.length })}
	</p>
{/if}

<div class="mt-4 overflow-x-auto rounded-card border bg-surface">
	<table class="w-full text-left text-sm">
		<thead class="text-sm font-semibold text-on-surface-variant">
			<tr>
				<th scope="col" class="px-4 py-3">{m.admin_moderation_log_when()}</th>
				<th scope="col" class="px-4">{m.admin_moderation_log_action()}</th>
				<th scope="col" class="px-4">{m.admin_moderation_log_target()}</th>
				<th scope="col" class="px-4">{m.admin_moderation_log_reason()}</th>
				<th scope="col" class="px-4">{m.admin_moderation_log_by()}</th>
				<th scope="col" class="px-4"></th>
			</tr>
		</thead>
		<tbody>
			{#each data.actions as action (action.id)}
				<tr class="border-t align-top">
					<td class="px-4 py-3 whitespace-nowrap">
						{dateFormatter.format(new Date(action.createdAt))}
					</td>
					<td class="px-4 py-3 whitespace-nowrap">{MODERATION_ACTION_LABELS[action.kind]()}</td>
					<td class="px-4 py-3">
						{#if action.post}
							{#if action.course}
								<span class="font-mono font-semibold whitespace-nowrap">{action.course.code}</span>
							{/if}
							<!-- A removed post's thread can't be opened, nor one its author deleted after a removal. -->
							{#if action.course && !action.post.isRemoved && !action.post.isDeleted}
								<a
									href={resolve(THREAD_ROUTE_IDS[action.post.kind], {
										courseId: action.course.id,
										postId: action.post.id
									})}
									class="underline">{postTitle(action.post)}</a
								>
							{:else}
								{postTitle(action.post)}
							{/if}
						{:else if action.member}
							{action.member.displayName}
							<span class="text-on-surface-variant">@{action.member.username}</span>
						{:else}
							{m.common_deleted_user()}
						{/if}
					</td>
					<td class="px-4 py-3">
						{#if action.reason}
							{REMOVAL_REASON_LABELS[action.reason]()}
						{/if}
						{#if action.note}
							<p class="wrap-break-word whitespace-pre-line text-on-surface-variant">
								{action.note}
							</p>
						{/if}
					</td>
					<td class="px-4 py-3 whitespace-nowrap"
						>{action.actor ? `@${action.actor.username}` : m.common_deleted_user()}</td
					>
					<td class="px-4 py-2">
						{#if action.post && restorableActionIds.includes(action.id)}
							<form method="POST" action="?/restore" use:enhance={adminFormSubmission.submit}>
								<input type="hidden" name="postId" value={action.post.id} />
								<Button
									type="submit"
									disabled={adminFormSubmission.isPending}
									variant="outlined"
									size="compact"
									aria-label={m.admin_moderation_log_restore_label({ title: action.post.title })}
									>{m.admin_moderation_log_restore()}</Button
								>
							</form>
						{/if}
					</td>
				</tr>
			{:else}
				<tr>
					<td colspan="6" class="px-4 py-3 text-on-surface-variant">
						{m.admin_moderation_log_empty()}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import ListFilterLinks from '#lib/components/admin/ListFilterLinks.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { tick } from 'svelte';
	import { FormActionSubmission } from '#lib/client/FormActionSubmission.svelte.ts';
	import { describeErrorCode } from '#lib/client/ErrorPresentation.ts';
	import { THREAD_ROUTE_IDS } from '#lib/client/navigation/CourseChannel.ts';
	import {
		MODERATION_ACTION_LABELS,
		REMOVAL_REASON_LABELS
	} from '#lib/client/moderation/ModerationLabels.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { ErrorCode } from '#lib/contracts/ErrorContract.ts';
	import type {
		ModerationActionListQuery,
		ModerationActionListResponse,
		ModerationActionResponse
	} from '#lib/contracts/ModerationContract.ts';

	/** The administrator's full log and a course moderator's own log, with Restore on removals. */
	let {
		title,
		explanation,
		pageHref,
		query,
		log,
		form
	}: {
		title: string;
		explanation: string;
		/** The resolved path of the page showing the log, which filters and pages link back to. */
		pageHref: string;
		query: ModerationActionListQuery;
		log: ModerationActionListResponse;
		form: { restoreError?: ErrorCode; restoredPostId?: string } | null;
	} = $props();

	let restoredStatus = $state<HTMLParagraphElement | null>(null);

	// A restored post's row can leave the list, taking the focused button with it.
	const restoreSubmission = new FormActionSubmission({
		updateOptions: { reset: true },
		afterResult: async (result) => {
			// A refused restore may mean the row is out of date, so the list reloads to show why.
			if (result.type === 'failure') await invalidateAll();
			if (result.type !== 'success') return;
			await tick();
			restoredStatus?.focus();
		}
	});

	const dateFormatter = new Intl.DateTimeFormat(getLocale(), {
		dateStyle: 'medium',
		timeStyle: 'short'
	});

	const isStillRemovedList = $derived(query.filter === 'still-removed');

	function queryFor(filter: ModerationActionListQuery['filter'], after?: string): string {
		return new URLSearchParams({
			...(filter !== 'all' && { filter }),
			...(after && { after })
		}).toString();
	}

	function hrefFor(filter: ModerationActionListQuery['filter'], after?: string): string {
		const search = queryFor(filter, after);
		return search ? `${pageHref}?${search}` : pageHref;
	}

	/** Keeps the filter and page, so the list reloads where it was after a restore. */
	const restoreAction = $derived.by(() => {
		const search = queryFor(query.filter, query.after);
		return search ? `?${search}&/restore` : '?/restore';
	});

	/** A post its author deleted has no title left; its removal stays in the log. */
	function postTitle(post: NonNullable<ModerationActionResponse['post']>): string {
		return post.isDeleted ? m.post_deleted_title() : post.title;
	}
</script>

<svelte:head><title>{title}</title></svelte:head>

<h1 class="text-headline font-bold">{title}</h1>
<p class="mt-2 text-sm text-on-surface-variant">
	{isStillRemovedList ? m.moderation_log_still_removed_explanation() : explanation}
</p>

<ListFilterLinks
	label={m.moderation_log_filter_label()}
	options={[
		{
			label: m.moderation_log_filter_all(),
			href: hrefFor('all'),
			isCurrent: !isStillRemovedList
		},
		{
			label: m.moderation_log_filter_still_removed(),
			href: hrefFor('still-removed'),
			isCurrent: isStillRemovedList
		}
	]}
/>

{#if restoreSubmission.failureMessage}
	<p class="mt-4 text-sm text-error" role="alert">{restoreSubmission.failureMessage}</p>
{/if}
{#if restoreSubmission.canShowResult && form?.restoreError}
	<p class="mt-4 text-sm text-error" role="alert">{describeErrorCode(form.restoreError)}</p>
{/if}
{#if restoreSubmission.canShowResult && form?.restoredPostId}
	<p bind:this={restoredStatus} tabindex="-1" class="mt-4 text-sm" role="status">
		{m.admin_moderation_log_restored()}
	</p>
{/if}

<!-- Focusable so the keyboard can scroll the table sideways on narrow screens. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
	role="region"
	aria-label={title}
	tabindex="0"
	class="mt-4 overflow-x-auto rounded-card border bg-surface"
>
	<table class="w-full text-left text-sm">
		<thead class="text-sm font-semibold text-on-surface-variant">
			<tr>
				<th scope="col" class="px-4 py-3">{m.admin_moderation_log_when()}</th>
				<th scope="col" class="px-4">{m.admin_moderation_log_action()}</th>
				<th scope="col" class="px-4">{m.admin_moderation_log_target()}</th>
				<th scope="col" class="px-4">{m.admin_moderation_log_reason()}</th>
				<th scope="col" class="px-4">{m.admin_moderation_log_by()}</th>
				<th scope="col" class="px-4"><span class="sr-only">{m.common_actions()}</span></th>
			</tr>
		</thead>
		<tbody>
			{#each log.actions as action (action.id)}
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
						{#if action.post && action.canRestore}
							<form method="POST" action={restoreAction} use:enhance={restoreSubmission.submit}>
								<input type="hidden" name="postId" value={action.post.id} />
								<input type="hidden" name="removalActionId" value={action.id} />
								<Button
									type="submit"
									disabled={restoreSubmission.isPending}
									variant="outlined"
									size="compact"
									aria-label={m.admin_moderation_log_restore_label({
										title: postTitle(action.post)
									})}>{m.admin_moderation_log_restore()}</Button
								>
							</form>
						{/if}
					</td>
				</tr>
			{:else}
				<tr>
					<td colspan="6" class="px-4 py-3 text-on-surface-variant">
						{#if query.after}
							{m.list_page_empty()}
						{:else if isStillRemovedList}
							{m.moderation_log_still_removed_empty()}
						{:else}
							{m.admin_moderation_log_empty()}
						{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

{#if query.after || log.nextCursor}
	<nav aria-label={m.moderation_log_pages()} class="mt-4 flex flex-wrap gap-2">
		{#if query.after}
			<Button variant="outlined" size="compact" href={hrefFor(query.filter)}
				>{m.moderation_log_newest()}</Button
			>
		{/if}
		{#if log.nextCursor}
			<Button variant="outlined" size="compact" href={hrefFor(query.filter, log.nextCursor)}
				>{m.moderation_log_older()}</Button
			>
		{/if}
	</nav>
{/if}

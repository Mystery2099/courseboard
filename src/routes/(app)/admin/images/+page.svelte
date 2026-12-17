<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import ListFilterLinks from '#lib/components/admin/ListFilterLinks.svelte';
	import StoredImageDeletion from '#lib/components/admin/StoredImageDeletion.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { resolve } from '$app/paths';
	import { tick } from 'svelte';
	import { THREAD_ROUTE_IDS } from '#lib/client/navigation/CourseChannel.ts';
	import { ByteSizeFormatter } from '#lib/client/media/ByteSizeFormatter.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type {
		StoredImageFilter,
		StoredImageResponse,
		StoredImageState
	} from '#lib/contracts/ImageContract.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const pageHref = resolve('/(app)/admin/images');
	const byteSizeFormatter = new ByteSizeFormatter(getLocale());
	// Seconds tell apart images uploaded together for one post.
	const dateFormatter = new Intl.DateTimeFormat(getLocale(), {
		dateStyle: 'medium',
		timeStyle: 'medium'
	});
	const percentFormatter = new Intl.NumberFormat(getLocale(), {
		style: 'percent',
		maximumFractionDigits: 1
	});

	const UNATTACHED_STATE_LABELS = {
		uploading: m.admin_images_state_uploading,
		pending: m.admin_images_state_pending,
		deleting: m.admin_images_state_deleting
	} as const satisfies Record<Exclude<StoredImageState, 'attached'>, () => string>;

	let deletionOutcome = $state<{ failureMessage: string | null } | null>(null);
	let deletionOutcomeMessage = $state<HTMLParagraphElement | null>(null);

	/** The reload can drop the row and its focused button, so focus moves to the outcome. */
	async function announceDeletionOutcome(failureMessage: string | null): Promise<void> {
		deletionOutcome = { failureMessage };
		await tick();
		deletionOutcomeMessage?.focus();
	}

	const usedFraction = $derived(Math.min(data.usedBytes / data.limitBytes, 1));
	const usageText = $derived(
		m.admin_images_usage({
			used: byteSizeFormatter.format(data.usedBytes),
			limit: byteSizeFormatter.format(data.limitBytes),
			percent: percentFormatter.format(usedFraction)
		})
	);

	function hrefFor(filter: StoredImageFilter, after?: string): string {
		const parameters = new URLSearchParams({
			...(filter !== 'all' && { filter }),
			...(after && { after })
		});
		return parameters.size > 0 ? `${pageHref}?${parameters}` : pageHref;
	}

	function postTitle(attachedTo: NonNullable<StoredImageResponse['attachedTo']>): string {
		return attachedTo.postState === 'deleted' ? m.post_deleted_title() : attachedTo.postTitle;
	}
</script>

<svelte:head><title>{m.admin_section_images()}</title></svelte:head>

<h1 class="text-headline font-bold">{m.admin_section_images()}</h1>
<p class="mt-2 text-sm text-on-surface-variant">{m.admin_images_explanation()}</p>

<section class="mt-6 max-w-xl" aria-labelledby="image-storage-usage-label">
	<h2 id="image-storage-usage-label" class="text-sm font-semibold">
		{m.admin_images_usage_label()}
	</h2>
	<div
		role="meter"
		aria-labelledby="image-storage-usage-label"
		aria-valuemin={0}
		aria-valuemax={data.limitBytes}
		aria-valuenow={Math.min(data.usedBytes, data.limitBytes)}
		aria-valuetext={usageText}
		class="mt-2 h-3 overflow-hidden rounded-full border border-outline bg-surface-container"
	>
		<div
			class={['h-full', usedFraction >= 0.9 ? 'bg-error' : 'bg-primary']}
			style:width="{usedFraction * 100}%"
		></div>
	</div>
	<p class="mt-2 text-sm">{usageText}</p>
</section>

<ListFilterLinks
	label={m.moderation_log_filter_label()}
	options={[
		{
			label: m.admin_images_filter_all(),
			href: hrefFor('all'),
			isCurrent: data.query.filter === 'all'
		},
		{
			label: m.admin_images_filter_unattached(),
			href: hrefFor('unattached'),
			isCurrent: data.query.filter === 'unattached'
		}
	]}
/>

{#if deletionOutcome?.failureMessage}
	<p bind:this={deletionOutcomeMessage} tabindex="-1" class="mt-4 text-sm text-error" role="alert">
		{deletionOutcome.failureMessage}
	</p>
{:else if deletionOutcome}
	<p bind:this={deletionOutcomeMessage} tabindex="-1" class="mt-4 text-sm" role="status">
		{m.admin_images_deleted()}
	</p>
{/if}

<!-- Focusable so the keyboard can scroll the table sideways on narrow screens. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
	role="region"
	aria-label={m.admin_section_images()}
	tabindex="0"
	class="mt-4 overflow-x-auto rounded-card border bg-surface"
>
	<table class="w-full text-left text-sm">
		<thead class="text-sm font-semibold text-on-surface-variant">
			<tr>
				<th scope="col" class="px-4 py-3">{m.admin_images_uploaded()}</th>
				<th scope="col" class="px-4">{m.admin_images_size()}</th>
				<th scope="col" class="px-4">{m.admin_images_uploader()}</th>
				<th scope="col" class="px-4">{m.admin_images_location()}</th>
				<th scope="col" class="px-4"><span class="sr-only">{m.common_actions()}</span></th>
			</tr>
		</thead>
		<tbody>
			{#each data.images as image (image.id)}
				{@const uploadedAt = dateFormatter.format(new Date(image.createdAt))}
				{@const size = byteSizeFormatter.format(image.byteSize)}
				<tr class="border-t align-top">
					<td class="px-4 py-3 whitespace-nowrap">{uploadedAt}</td>
					<td class="px-4 py-3 whitespace-nowrap">
						{size}
						<span class="block text-on-surface-variant">
							{m.admin_images_dimensions({ width: image.width, height: image.height })}
						</span>
					</td>
					<td class="px-4 py-3 whitespace-nowrap">
						{image.uploader ? `@${image.uploader.username}` : m.common_deleted_user()}
					</td>
					<td class="px-4 py-3">
						{#if image.attachedTo}
							{@const attachedTo = image.attachedTo}
							<span class="font-mono font-semibold whitespace-nowrap">{attachedTo.courseCode}</span>
							{#if attachedTo.postState === 'published'}
								<a
									href={resolve(THREAD_ROUTE_IDS[attachedTo.postKind], {
										courseId: attachedTo.courseId,
										postId: attachedTo.postId
									})}
									class="underline">{postTitle(attachedTo)}</a
								>
							{:else}
								{postTitle(attachedTo)}
							{/if}
							<span class="block text-on-surface-variant">
								{attachedTo.replyId ? m.admin_images_on_reply() : m.admin_images_on_post()}
								{#if attachedTo.postState === 'removed'}
									· {m.admin_images_post_removed()}
								{/if}
							</span>
							{#if attachedTo.altText}
								<span class="block text-on-surface-variant">
									{m.admin_images_alt_text({ altText: attachedTo.altText })}
								</span>
							{/if}
						{:else if image.state !== 'attached'}
							{UNATTACHED_STATE_LABELS[image.state]()}
						{/if}
					</td>
					<td class="px-4 py-2">
						{#if image.state !== 'uploading'}
							<StoredImageDeletion
								imageId={image.id}
								accessibleLabel={image.attachedTo?.altText
									? m.admin_images_delete_described_label({
											altText: image.attachedTo.altText,
											size,
											date: uploadedAt
										})
									: m.admin_images_delete_label({ size, date: uploadedAt })}
								attachedPostTitle={image.attachedTo ? postTitle(image.attachedTo) : null}
								onSettled={announceDeletionOutcome}
							/>
						{/if}
					</td>
				</tr>
			{:else}
				<tr>
					<td colspan="5" class="px-4 py-3 text-on-surface-variant">
						{#if data.query.after}
							{m.list_page_empty()}
						{:else if data.query.filter === 'unattached'}
							{m.admin_images_unattached_empty()}
						{:else}
							{m.admin_images_empty()}
						{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

{#if data.query.after || data.nextCursor}
	<nav aria-label={m.admin_images_pages()} class="mt-4 flex flex-wrap gap-2">
		{#if data.query.after}
			<Button variant="outlined" size="compact" href={hrefFor(data.query.filter)}
				>{m.admin_images_newest()}</Button
			>
		{/if}
		{#if data.nextCursor}
			<Button variant="outlined" size="compact" href={hrefFor(data.query.filter, data.nextCursor)}
				>{m.admin_images_older()}</Button
			>
		{/if}
	</nav>
{/if}

<script lang="ts">
	import { untrack } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { ScrollTargetReveal } from '#lib/client/navigation/ScrollTargetReveal.ts';
	import MarkdownBody from './MarkdownBody.svelte';
	import type { PendingReply } from '#lib/client/content/ReplySubmissionQueue.svelte.ts';

	let {
		pendingReply,
		onRetry,
		onRetryWithoutImages,
		onDiscard
	}: {
		pendingReply: PendingReply;
		onRetry: () => void;
		/** For a reply whose images expired before it was stored. */
		onRetryWithoutImages: () => void;
		onDiscard: () => void;
	} = $props();

	let card = $state<HTMLElement | null>(null);
	let failureRow = $state<HTMLElement | null>(null);
	let previousStatus = untrack(() => pendingReply.status);

	// A failure adds a row of buttons, which could land under the reply bar or dock. While the card
	// shows above them and the row is on screen, the row is brought clear of them, even when the card
	// is taller than the view. A row further down is left alone, so a reader elsewhere keeps their place.
	$effect(() => {
		const status = pendingReply.status;
		if (status === previousStatus) return;
		previousStatus = status;
		if (status !== 'failed' || !card || !failureRow) return;
		const bounds = card.getBoundingClientRect();
		const isRowOnScreen = failureRow.getBoundingClientRect().top < window.innerHeight;
		if (bounds.top < ScrollTargetReveal.visibleAreaBottom() && bounds.bottom > 0 && isRowOnScreen) {
			failureRow.scrollIntoView({ block: 'nearest' });
		}
	});
</script>

<div
	bind:this={card}
	id="pending-reply-{pendingReply.submissionId}"
	class="rounded-2xl border border-dashed p-3"
>
	<MarkdownBody
		class="text-on-surface-variant"
		markdown={pendingReply.bodyMarkdown}
		topHeadingLevel={3}
	/>
	{#each pendingReply.images as image (image.imageId)}
		<p class="mt-1 text-sm text-on-surface-variant">
			{m.pending_reply_image({ altText: image.altText })}
		</p>
	{/each}
	{#if pendingReply.status === 'sending'}
		<p class="mt-2 text-sm text-on-surface-variant" role="status">{m.pending_reply_sending()}</p>
	{:else}
		<div bind:this={failureRow} class="mt-2 flex flex-wrap items-center gap-2 text-sm">
			<p class="text-error" role="alert">
				{m.pending_reply_not_sent({ reason: pendingReply.errorMessage ?? '' })}
			</p>
			<Button variant="outlined" size="compact" onclick={onRetry}>{m.common_retry()}</Button>
			{#if pendingReply.wereImagesUnavailable}
				<Button variant="outlined" size="compact" onclick={onRetryWithoutImages}
					>{m.pending_reply_send_without_images()}</Button
				>
			{/if}
			<Button variant="text" size="compact" onclick={onDiscard}>{m.common_discard()}</Button>
		</div>
	{/if}
</div>

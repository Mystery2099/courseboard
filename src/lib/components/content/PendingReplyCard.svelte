<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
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
</script>

<div id="pending-reply-{pendingReply.submissionId}" class="rounded-2xl border border-dashed p-3">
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
		<div class="mt-2 flex flex-wrap items-center gap-2 text-sm">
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

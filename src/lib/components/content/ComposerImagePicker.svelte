<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import ImagePlus from 'lucide-svelte/icons/image-plus';
	import X from 'lucide-svelte/icons/x';
	import { m } from '#lib/paraglide/messages.js';
	import { describeRequestFailure } from '#lib/client/ErrorPresentation.ts';
	import type { ComposerImageUploads } from '#lib/client/content/ComposerImageUploads.svelte.ts';
	import {
		ACCEPTED_IMAGE_TYPES,
		IMAGE_ALT_TEXT_MAX_LENGTH,
		IMAGE_ATTACHMENT_LIMIT,
		IMAGE_UPLOAD_MAX_BYTES
	} from '#lib/contracts/ImageContract.ts';

	let {
		uploads,
		compact = false
	}: {
		uploads: ComposerImageUploads;
		/** For the reply bar: only the chosen images, since the bar has its own Add button. */
		compact?: boolean;
	} = $props();

	const pickerId = $props.id();
	let fileInput = $state<HTMLInputElement | null>(null);

	export function chooseFiles() {
		fileInput?.click();
	}

	function addChosenFiles(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		uploads.add(input.files ?? []);
		// Lets the same file be chosen again after it is removed.
		input.value = '';
	}
</script>

<input
	bind:this={fileInput}
	type="file"
	accept={ACCEPTED_IMAGE_TYPES}
	multiple
	class="sr-only"
	tabindex="-1"
	aria-hidden="true"
	onchange={addChosenFiles}
/>
{#if !compact || uploads.images.length > 0}
	<fieldset
		class={['flex min-w-0 flex-col', compact ? 'gap-2' : 'gap-3']}
		aria-describedby="{pickerId}-help"
	>
		<legend class={compact ? 'sr-only' : 'text-sm font-semibold'}>{m.composer_images()}</legend>
		<p id="{pickerId}-help" class={compact ? 'sr-only' : 'text-sm text-on-surface-variant'}>
			{m.composer_images_help({
				limit: IMAGE_ATTACHMENT_LIMIT,
				maximumMegabytes: IMAGE_UPLOAD_MAX_BYTES / (1024 * 1024)
			})}
		</p>
		{#each uploads.images as image, index (image.localId)}
			{@const position = index + 1}
			{@const statusId = `${pickerId}-${image.localId}-status`}
			<div class={['flex rounded-card border', compact ? 'gap-2 p-2' : 'gap-3 p-3']}>
				<div
					class={[
						'shrink-0 overflow-hidden rounded-field bg-surface-container',
						compact ? 'size-12' : 'size-19'
					]}
				>
					{#if image.previewUrl}
						<img
							src={image.previewUrl}
							alt={m.composer_image_preview({ position })}
							class="size-full object-cover"
						/>
					{/if}
				</div>
				<div class="flex min-w-0 grow flex-col gap-1">
					<label class="flex flex-col gap-1">
						<span class={compact ? 'sr-only' : 'text-sm font-semibold'}
							>{m.composer_image_alt({ position })}</span
						>
						<input
							type="text"
							class="min-h-11 rounded-field px-3 py-2 text-base"
							placeholder={compact ? m.composer_image_alt({ position }) : undefined}
							bind:value={image.altText}
							disabled={uploads.isSending}
							maxlength={IMAGE_ALT_TEXT_MAX_LENGTH}
							aria-invalid={image.altTextError ? 'true' : undefined}
							aria-describedby={statusId}
						/>
					</label>
					<p id={statusId} class="flex flex-col text-sm empty:hidden" aria-live="polite">
						{#if image.altTextError}
							<span class="text-error">{image.altTextError}</span>
						{/if}
						{#if image.status === 'uploading'}
							<span class="text-on-surface-variant">{m.composer_image_uploading()}</span>
						{:else if image.status === 'failed'}
							<span class="text-error"
								>{m.composer_image_failed()}: {describeRequestFailure(
									image.failure,
									m.composer_image_failed
								)}</span
							>
						{/if}
					</p>
					{#if image.status === 'failed' && !image.isTooLarge}
						<div>
							<Button
								variant="text"
								size="compact"
								disabled={uploads.isSending}
								onclick={() => image.upload()}>{m.composer_image_retry()}</Button
							>
						</div>
					{/if}
				</div>
				<Button
					variant="ghost"
					size="icon"
					aria-label={m.composer_image_remove({ position })}
					disabled={!uploads.canRemove(image)}
					onclick={() => uploads.remove(image)}><X size={20} aria-hidden="true" /></Button
				>
			</div>
		{/each}
		{#if uploads.skippedOverLimit}
			<p class="text-sm text-on-surface-variant" role="status">
				{m.composer_images_limit_reached({ limit: IMAGE_ATTACHMENT_LIMIT })}
			</p>
		{/if}
		{#if uploads.showsFailureNotice}
			<p class="text-sm text-error" role="alert">{m.composer_images_failed()}</p>
		{/if}
		{#if !compact && uploads.canAddMore}
			<div>
				<Button variant="outlined" size="compact" onclick={chooseFiles}
					><ImagePlus size={18} aria-hidden="true" /> {m.composer_add_image()}</Button
				>
			</div>
		{/if}
	</fieldset>
{/if}

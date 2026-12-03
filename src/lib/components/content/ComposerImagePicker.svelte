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
		IMAGE_UPLOAD_MAX_BYTES,
		POST_IMAGE_LIMIT
	} from '#lib/contracts/ImageContract.ts';

	let {
		uploads,
		altTextErrors
	}: {
		uploads: ComposerImageUploads;
		/** Keyed by each image's `localId`. */
		altTextErrors: Record<string, string | undefined>;
	} = $props();

	const pickerId = $props.id();
	let fileInput = $state<HTMLInputElement | null>(null);

	function addChosenFiles(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		uploads.add(input.files ?? []);
		// Lets the same file be chosen again after it is removed.
		input.value = '';
	}
</script>

<fieldset class="flex flex-col gap-3" aria-describedby="{pickerId}-help">
	<legend class="text-sm font-semibold">{m.post_composer_images()}</legend>
	<p id="{pickerId}-help" class="text-sm text-on-surface-variant">
		{m.post_composer_images_help({
			limit: POST_IMAGE_LIMIT,
			maximumMegabytes: IMAGE_UPLOAD_MAX_BYTES / (1024 * 1024)
		})}
	</p>
	{#each uploads.images as image, index (image.localId)}
		{@const position = index + 1}
		<div class="flex gap-3 rounded-card border p-3">
			<div class="size-19 shrink-0 overflow-hidden rounded-field bg-surface-container">
				{#if image.previewUrl}
					<img
						src={image.previewUrl}
						alt={m.post_composer_image_preview({ position })}
						class="size-full object-cover"
					/>
				{/if}
			</div>
			<div class="flex min-w-0 grow flex-col gap-1">
				<label class="flex flex-col gap-1">
					<span class="text-sm font-semibold">{m.post_composer_image_alt({ position })}</span>
					<input
						type="text"
						class="min-h-11 rounded-field px-3 py-2 text-base"
						bind:value={image.altText}
						maxlength={IMAGE_ALT_TEXT_MAX_LENGTH}
						aria-invalid={altTextErrors[image.localId] ? 'true' : undefined}
						aria-describedby="{pickerId}-{image.localId}-status"
					/>
				</label>
				<p id="{pickerId}-{image.localId}-status" class="flex flex-col text-sm" aria-live="polite">
					{#if altTextErrors[image.localId]}
						<span class="text-error">{altTextErrors[image.localId]}</span>
					{/if}
					{#if image.status === 'uploading'}
						<span class="text-on-surface-variant">{m.post_composer_image_uploading()}</span>
					{:else if image.status === 'failed'}
						<span class="text-error"
							>{m.post_composer_image_failed()}: {describeRequestFailure(
								image.failure,
								m.post_composer_image_failed
							)}</span
						>
					{/if}
				</p>
				{#if image.status === 'failed'}
					<div>
						<Button variant="text" size="compact" onclick={() => image.upload()}
							>{m.post_composer_image_retry()}</Button
						>
					</div>
				{/if}
			</div>
			<Button
				variant="ghost"
				size="icon"
				aria-label={m.post_composer_image_remove({ position })}
				onclick={() => uploads.remove(image)}><X size={20} aria-hidden="true" /></Button
			>
		</div>
	{/each}
	{#if uploads.canAddMore}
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
		<div>
			<Button variant="outlined" size="compact" onclick={() => fileInput?.click()}
				><ImagePlus size={18} aria-hidden="true" /> {m.post_composer_add_image()}</Button
			>
		</div>
	{/if}
</fieldset>

<script lang="ts">
	import X from 'lucide-svelte/icons/x';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { LIGHTBOX_IMAGE_LINK_CLASS } from '#lib/client/content/ImageLightbox.ts';
	import { imageEndpoints, type AttachedImageResponse } from '#lib/contracts/ImageContract.ts';

	let { image }: { image: AttachedImageResponse } = $props();

	const contentPath = $derived(resolve(imageEndpoints.getImage.path, { imageId: image.id }));
	let isHiddenByReader = $state(false);
	let hasBeenShownAgain = $state(false);

	function focusOnMount(element: HTMLElement) {
		element.focus();
	}
</script>

<!-- Shown like a link preview of an image, so uploads and linked images read the same. -->
{#if isHiddenByReader}
	<Button
		{@attach focusOnMount}
		variant="text"
		size="compact"
		onclick={() => {
			isHiddenByReader = false;
			hasBeenShownAgain = true;
		}}
	>
		{m.link_preview_show_image()}
	</Button>
{:else}
	<div class="relative w-fit max-w-full overflow-hidden rounded-2xl border bg-surface-container">
		<!-- Opens the full-size image in the lightbox, since the thread scales it down to fit. -->
		<a
			href={contentPath}
			class={[LIGHTBOX_IMAGE_LINK_CLASS, 'block cursor-zoom-in focus-visible:-outline-offset-4']}
			data-pswp-width={image.width}
			data-pswp-height={image.height}
		>
			<img
				class="block h-auto max-h-80 min-h-13 w-auto max-w-full min-w-13 object-contain"
				src={contentPath}
				alt={image.altText}
				width={image.width}
				height={image.height}
				loading="lazy"
			/>
			<span class="sr-only">{m.thread_image_view_full_size()}</span>
		</a>
		<button
			{@attach (element: HTMLElement) => {
				if (hasBeenShownAgain) element.focus();
			}}
			type="button"
			class="absolute top-2 right-2 flex size-9 cursor-pointer items-center justify-center rounded-full bg-black/70 text-white"
			aria-label={m.link_preview_hide_image()}
			onclick={() => (isHiddenByReader = true)}
		>
			<X class="size-5" aria-hidden="true" />
		</button>
	</div>
{/if}

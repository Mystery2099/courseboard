<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import type { AttachedImageResponse } from '#lib/contracts/ImageContract.ts';

	let {
		images,
		maxHeightClass = 'max-h-[70vh]',
		class: className
	}: {
		images: AttachedImageResponse[];
		/** Replies show smaller images than the post they answer. */
		maxHeightClass?: string;
		class?: ClassValue;
	} = $props();
</script>

{#if images.length > 0}
	<div class={['flex flex-col gap-3', className]}>
		{#each images as image (image.id)}
			{@const contentPath = resolve('/api/images/[imageId]', { imageId: image.id })}
			<!-- Opens the full-size image, since the thread scales it down to fit. -->
			<a href={contentPath} target="_blank" rel="noopener" class="self-start">
				<img
					src={contentPath}
					alt={image.altText}
					width={image.width}
					height={image.height}
					loading="lazy"
					class={['h-auto w-auto max-w-full rounded-card border object-contain', maxHeightClass]}
				/>
				<span class="sr-only">{m.thread_image_opens_new_tab()}</span>
			</a>
		{/each}
	</div>
{/if}

<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import type { AttachedImageResponse } from '#lib/contracts/ImageContract.ts';
	import { imageLightbox } from '#lib/client/content/ImageLightbox.ts';
	import AttachedImageCard from './AttachedImageCard.svelte';

	let { images, class: className }: { images: AttachedImageResponse[]; class?: ClassValue } =
		$props();
</script>

{#if images.length > 0}
	<div {@attach imageLightbox()} class={['flex flex-col gap-2', className]}>
		{#each images as image (image.id)}
			<AttachedImageCard {image} />
		{/each}
	</div>
{/if}

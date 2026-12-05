<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import type { AttachedImageResponse } from '#lib/contracts/ImageContract.ts';
	import { imageLightbox } from '#lib/client/content/ImageLightbox.ts';
	import ModalShortcutScope from '#lib/components/shortcuts/ModalShortcutScope.svelte';
	import AttachedImageCard from './AttachedImageCard.svelte';

	let { images, class: className }: { images: AttachedImageResponse[]; class?: ClassValue } =
		$props();

	let isLightboxOpen = $state(false);
</script>

{#if images.length > 0}
	<div
		{@attach imageLightbox((isOpen) => (isLightboxOpen = isOpen))}
		class={['flex flex-col gap-2', className]}
	>
		{#each images as image (image.id)}
			<AttachedImageCard {image} />
		{/each}
	</div>
	{#if isLightboxOpen}
		<ModalShortcutScope />
	{/if}
{/if}

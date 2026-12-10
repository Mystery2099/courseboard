<script lang="ts">
	import type { Snippet } from 'svelte';
	import type CircleAlert from 'lucide-svelte/icons/circle-alert';

	/** An empty, no-results, or error state: an icon, a heading, what to do next, and its actions. */
	let {
		icon: Icon,
		title,
		detail,
		headingLevel = 2,
		actions
	}: {
		icon: typeof CircleAlert;
		title: string;
		detail?: string;
		/** The page's own heading is level 1; a state inside a page is level 2. */
		headingLevel?: 1 | 2;
		actions?: Snippet;
	} = $props();
</script>

<div class="flex flex-col items-center py-10 text-center">
	<Icon size={48} class="text-on-surface-variant" aria-hidden="true" />
	<svelte:element
		this={`h${headingLevel}`}
		class={[
			'mt-4 font-heading font-bold text-balance',
			headingLevel === 1 ? 'text-headline' : 'text-xl'
		]}
	>
		{title}
	</svelte:element>
	{#if detail}
		<p class="mt-2 max-w-md text-on-surface-variant">{detail}</p>
	{/if}
	{#if actions}
		<div class="mt-6 flex flex-wrap justify-center gap-2">{@render actions()}</div>
	{/if}
</div>

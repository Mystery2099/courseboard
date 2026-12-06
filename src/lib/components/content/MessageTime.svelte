<script lang="ts">
	import { onMount } from 'svelte';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { MessageTimeFormatter } from '#lib/client/time/MessageTimeFormatter.ts';
	import { getMessageDisplayPreferences } from '#lib/client/content/MessageDisplayPreferences.ts';

	let { isoDate }: { isoDate: string } = $props();

	const preferences = getMessageDisplayPreferences();
	// Hydrates with the server's time zone, so the text matches, then switches to the browser's.
	let isHydrated = $state(false);
	onMount(() => (isHydrated = true));
	const formatter = $derived(
		new MessageTimeFormatter(getLocale(), isHydrated ? undefined : preferences.renderedTimeZone)
	);
</script>

<time datetime={isoDate} title={formatter.formatFull(isoDate)}>{formatter.format(isoDate)}</time>

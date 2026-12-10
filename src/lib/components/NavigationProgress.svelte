<script lang="ts">
	import { navigating } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';

	/** Faster page loads show nothing, so quick navigation doesn't flicker. */
	const PROGRESS_DELAY_MS = 300;

	let isShown = $state(false);
	$effect(() => {
		isShown = false;
		if (!navigating.to) return;
		const timer = setTimeout(() => (isShown = true), PROGRESS_DELAY_MS);
		return () => clearTimeout(timer);
	});
</script>

<!-- Pages loaded by the server show nothing new until they arrive, so this marks the wait. -->
<p class="sr-only" role="status">{isShown ? m.common_loading() : ''}</p>
{#if isShown}
	<div
		class="fixed inset-x-0 top-0 z-50 h-1 overflow-hidden bg-primary-container"
		aria-hidden="true"
	>
		<div
			class="h-full w-1/3 bg-primary motion-safe:animate-[navigation-progress_1.2s_ease-in-out_infinite]"
		></div>
	</div>
{/if}

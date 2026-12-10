<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import StateMessage from '#lib/components/StateMessage.svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { describeErrorCode } from '#lib/client/ErrorPresentation.ts';
	import { m } from '#lib/paraglide/messages.js';
	import CircleAlert from 'lucide-svelte/icons/circle-alert';
	import Lock from 'lucide-svelte/icons/lock';
	import SearchX from 'lucide-svelte/icons/search-x';

	const isForbidden = $derived(page.status === 403);
	// Only the administrator check's own refusal; a suspension there keeps its own explanation.
	const isAdministratorArea = $derived(
		page.error?.code === 'forbidden' && (page.route.id?.startsWith('/(app)/admin') ?? false)
	);
	const heading = $derived(
		page.status === 404
			? m.error_page_not_found()
			: isAdministratorArea
				? m.error_page_admin_only()
				: isForbidden
					? m.error_page_forbidden()
					: m.error_page_failed()
	);
	// Unexpected errors carry no code; their English message is for logs only.
	const description = $derived(
		isAdministratorArea
			? m.error_page_admin_only_detail()
			: page.error?.code
				? describeErrorCode(page.error.code)
				: page.status === 404
					? m.error_page_not_found_detail()
					: m.error_internal_error()
	);
	const icon = $derived(page.status === 404 ? SearchX : isForbidden ? Lock : CircleAlert);
</script>

<svelte:head><title>{heading}</title></svelte:head>

<div class="mx-auto max-w-2xl px-4 py-16">
	<StateMessage {icon} title={heading} detail={description} headingLevel={1}>
		{#snippet actions()}
			<Button variant="filled" href={resolve('/')}>{m.error_page_home()}</Button>
		{/snippet}
	</StateMessage>
	<p class="text-center font-mono text-sm text-on-surface-variant">{page.status}</p>
</div>

<script lang="ts">
	import { untrack } from 'svelte';
	import { online } from 'svelte/reactivity/window';
	import Wifi from 'lucide-svelte/icons/wifi';
	import WifiOff from 'lucide-svelte/icons/wifi-off';
	import RefreshCw from 'lucide-svelte/icons/refresh-cw';
	import type { RealtimeConnectionStatus } from '#lib/client/realtime/RealtimeConnection.svelte.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';

	let { realtimeStatus }: { realtimeStatus: RealtimeConnectionStatus | null } = $props();

	/** A socket that reconnects within this time, as after a short network blip, shows nothing. */
	const RECONNECTING_NOTICE_DELAY_MS = 3_000;
	const BACK_ONLINE_NOTICE_MS = 4_000;

	let offlineSince = $state<Date | null>(null);
	let showsBackOnline = $state(false);
	let showsReconnecting = $state(false);

	$effect(() => {
		if (online.current === false) {
			untrack(() => {
				if (!offlineSince) offlineSince = new Date();
			});
			showsBackOnline = false;
			return;
		}
		if (!online.current || !untrack(() => offlineSince)) return;
		offlineSince = null;
		// Query data refetches on its own once the browser is back online. Page data loaded by the
		// server is left alone: a reload on a connection that drops again would replace the page.
		showsBackOnline = true;
		const timer = setTimeout(() => (showsBackOnline = false), BACK_ONLINE_NOTICE_MS);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		showsReconnecting = false;
		if (realtimeStatus !== 'disconnected' || online.current === false) return;
		const timer = setTimeout(() => (showsReconnecting = true), RECONNECTING_NOTICE_DELAY_MS);
		return () => clearTimeout(timer);
	});

	const message = $derived(
		offlineSince
			? m.connection_offline({
					time: new Intl.DateTimeFormat(getLocale(), { timeStyle: 'short' }).format(offlineSince)
				})
			: showsReconnecting
				? m.connection_reconnecting()
				: showsBackOnline
					? m.connection_back_online()
					: ''
	);
	const Icon = $derived(offlineSince ? WifiOff : showsReconnecting ? RefreshCw : Wifi);
</script>

<!-- Announced from here, so the banner appearing and changing is read out once. -->
<p class="sr-only" role="status">{message}</p>
{#if message}
	<!-- Sticky, so a reader scrolled down a thread still sees it. -->
	<div class="pointer-events-none sticky top-0 z-30 mx-auto max-w-3xl px-4 pt-3" aria-hidden="true">
		<p
			class={[
				'flex items-start gap-3 rounded-card px-4 py-3 text-sm shadow-raised',
				offlineSince
					? 'bg-warning-container text-on-warning-container'
					: showsReconnecting
						? 'bg-surface-container text-on-surface'
						: 'bg-success-container text-on-success-container'
			]}
		>
			<Icon size={20} class="mt-px shrink-0" aria-hidden="true" />
			<span>{message}</span>
		</p>
	</div>
{/if}

<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import { ClerkProvider } from 'svelte-clerk';
	import { QueryClient, QueryClientProvider } from '@tanstack/svelte-query';
	import { browser } from '$app/env';
	import { PUBLIC_CLERK_PUBLISHABLE_KEY } from '$app/env/public';
	import AccountScopedQueryCache from '#lib/components/AccountScopedQueryCache.svelte';
	import AccountScopedLocalData from '#lib/components/AccountScopedLocalData.svelte';
	import NavigationProgress from '#lib/components/NavigationProgress.svelte';
	import {
		loadClerkLocalization,
		resolveClerkPreconnectOrigin,
		type ClerkLocalization
	} from '#lib/client/ClerkLocalization.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const clerkOrigin = resolveClerkPreconnectOrigin(PUBLIC_CLERK_PUBLISHABLE_KEY);
	const locale = getLocale();
	let clerkLocalization = $state<ClerkLocalization | undefined>(undefined);
	if (browser && locale !== 'en') {
		void loadClerkLocalization(locale).then((loaded) => (clerkLocalization = loaded));
	}

	// One client per browser session; SSR gets a fresh client per request. Sends fail at once while
	// offline instead of waiting unseen for the connection, so the form keeps its text and says so.
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { enabled: browser, staleTime: 30_000 },
			mutations: { networkMode: 'always' }
		}
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	{#if clerkOrigin}
		<link rel="preconnect" href={clerkOrigin} crossorigin="anonymous" />
	{/if}
</svelte:head>

<!-- Changing the language reloads the page, so the localization is read once. -->
<ClerkProvider telemetry={{ disabled: true }} localization={clerkLocalization}>
	<QueryClientProvider client={queryClient}>
		<NavigationProgress />
		<AccountScopedQueryCache>
			<AccountScopedLocalData>
				{@render children()}
			</AccountScopedLocalData>
		</AccountScopedQueryCache>
	</QueryClientProvider>
</ClerkProvider>

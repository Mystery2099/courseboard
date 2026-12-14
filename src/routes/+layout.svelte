<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import { ClerkProvider } from 'svelte-clerk';
	import { QueryClient, QueryClientProvider } from '@tanstack/svelte-query';
	import { browser } from '$app/env';
	import AccountScopedQueryCache from '#lib/components/AccountScopedQueryCache.svelte';
	import AccountScopedLocalData from '#lib/components/AccountScopedLocalData.svelte';
	import NavigationProgress from '#lib/components/NavigationProgress.svelte';
	import { loadClerkLocalization, type ClerkLocalization } from '#lib/client/ClerkLocalization.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	// Changing the language reloads the page, so the localization loads once. English needs none,
	// and another locale's Clerk screens show in English until its dictionary arrives.
	let clerkLocalization = $state<ClerkLocalization | undefined>(undefined);
	if (browser) {
		void loadClerkLocalization(getLocale())
			.then((loaded) => (clerkLocalization = loaded))
			.catch((cause) => console.warn('Could not load Clerk localization:', cause));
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
</svelte:head>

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

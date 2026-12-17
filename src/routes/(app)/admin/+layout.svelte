<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const adminSections = [
		{
			label: m.admin_section_invitations,
			routeId: '/(app)/admin/invitations',
			href: resolve('/(app)/admin/invitations')
		},
		{
			label: m.admin_section_catalog,
			routeId: '/(app)/admin/catalog',
			href: resolve('/(app)/admin/catalog')
		},
		{
			label: m.admin_section_moderators,
			routeId: '/(app)/admin/moderators',
			href: resolve('/(app)/admin/moderators')
		},
		{
			label: m.admin_section_moderation_log,
			routeId: '/(app)/admin/moderation-log',
			href: resolve('/(app)/admin/moderation-log')
		},
		{
			label: m.admin_section_images,
			routeId: '/(app)/admin/images',
			href: resolve('/(app)/admin/images')
		},
		{
			label: m.admin_section_word_filter,
			routeId: '/(app)/admin/word-filter',
			href: resolve('/(app)/admin/word-filter')
		}
	];
</script>

<div class="desktop:flex">
	<nav
		aria-label={m.admin_title()}
		class="border-b bg-surface-sidebar px-3 py-4 desktop:sticky desktop:top-0 desktop:h-dvh desktop:w-64 desktop:shrink-0 desktop:border-r desktop:border-b-0 desktop:py-6"
	>
		<p class="px-3 font-mono text-sm font-semibold text-primary">{m.admin_eyebrow()}</p>
		<p class="px-3 text-headline font-bold">{m.admin_title()}</p>
		<ul class="mt-4 flex gap-1 overflow-x-auto desktop:flex-col">
			{#each adminSections as section (section.routeId)}
				<li>
					<a
						href={section.href}
						aria-current={page.route.id === section.routeId ? 'page' : undefined}
						class="flex min-h-11 items-center rounded-xl navigation-item px-3 whitespace-nowrap"
						>{section.label()}</a
					>
				</li>
			{/each}
		</ul>
	</nav>
	<main class="min-w-0 flex-1 px-4 py-8 desktop:px-10">
		{@render children()}
	</main>
</div>

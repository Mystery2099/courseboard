<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { useClerkContext } from 'svelte-clerk';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import {
		PROFILE_SECTIONS,
		PROFILE_SECTION_ICONS,
		PROFILE_SECTION_LABELS,
		PROFILE_SECTION_ROUTE_IDS,
		findProfileSection
	} from '#lib/client/navigation/ProfileSection.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const currentSection = $derived(findProfileSection(page.route.id));
	const clerkContext = useClerkContext();
	const imageUrl = $derived(clerkContext.user?.hasImage ? clerkContext.user.imageUrl : null);
</script>

<!-- Laid out like a course space: a banner and its pages in a sidebar, tabs across a phone. -->
<div class="desktop:flex">
	<nav
		aria-label={m.profile_title()}
		class="sticky top-0 hidden h-dvh w-[256px] shrink-0 overflow-x-hidden overflow-y-auto border-r bg-surface-sidebar [overflow-wrap:anywhere] desktop:block"
	>
		<div class="flex items-center gap-3 bg-(image:--banner) px-[24px] pt-6 pb-5 text-on-rail">
			<UserAvatar
				username={data.profile.username}
				displayName={data.profile.displayName}
				{imageUrl}
				size={48}
				class="shrink-0"
			/>
			<div class="min-w-0">
				<p class="font-heading text-xl leading-snug font-bold">{data.profile.displayName}</p>
				<p class="text-sm">@{data.profile.username}</p>
			</div>
		</div>
		<ul class="mt-3 flex flex-col gap-1 px-[12px]">
			{#each PROFILE_SECTIONS as section (section)}
				{@const SectionIcon = PROFILE_SECTION_ICONS[section]}
				<li>
					<a
						href={resolve(PROFILE_SECTION_ROUTE_IDS[section])}
						aria-current={section === currentSection ? 'page' : undefined}
						class="flex min-h-11 items-center gap-[12px] rounded-xl navigation-item px-[12px]"
					>
						<SectionIcon size={18} class="shrink-0" aria-hidden="true" />
						<span class="min-w-0">{PROFILE_SECTION_LABELS[section]()}</span>
					</a>
				</li>
			{/each}
		</ul>
	</nav>

	<div class="min-w-0 flex-1">
		<nav aria-label={m.profile_title()} class="grid grid-cols-4 border-b bg-surface desktop:hidden">
			{#each PROFILE_SECTIONS as section (section)}
				<a
					href={resolve(PROFILE_SECTION_ROUTE_IDS[section])}
					aria-current={section === currentSection ? 'page' : undefined}
					class="relative flex min-h-12 items-center justify-center state-layer px-1 py-1 text-center text-sm font-semibold [overflow-wrap:anywhere] text-on-surface-variant transition-colors duration-150 focus-visible:-outline-offset-2 aria-[current=page]:font-bold aria-[current=page]:text-on-surface aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-3 aria-[current=page]:after:bottom-0 aria-[current=page]:after:h-[3px] aria-[current=page]:after:rounded-t-full aria-[current=page]:after:bg-indicator max-[359px]:text-xs"
					>{PROFILE_SECTION_LABELS[section]()}</a
				>
			{/each}
		</nav>
		{@render children()}
	</div>
</div>

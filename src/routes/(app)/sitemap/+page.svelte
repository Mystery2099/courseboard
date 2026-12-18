<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { ADMIN_SECTIONS } from '#lib/client/navigation/AdminSection.ts';
	import {
		PROFILE_SECTIONS,
		PROFILE_SECTION_LABELS,
		PROFILE_SECTION_ROUTE_IDS
	} from '#lib/client/navigation/ProfileSection.ts';
	import {
		COURSE_CHANNELS,
		COURSE_CHANNEL_LABELS,
		COURSE_CHANNEL_ROUTE_IDS
	} from '#lib/client/navigation/CourseChannel.ts';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>{m.navigation_site_map()}</title></svelte:head>

{#snippet entry(href: ReturnType<typeof resolve>, label: string, accessibleName?: string)}
	<li>
		<a
			{href}
			aria-label={accessibleName}
			class="flex min-h-11 items-center justify-between gap-2 rounded-xl navigation-item px-3"
			>{label}<ChevronRight size={16} aria-hidden="true" /></a
		>
	</li>
{/snippet}

<main class="mx-auto max-w-4xl px-4 py-8 tablet:px-8">
	<h1 class="mb-6 text-headline font-bold">{m.navigation_site_map()}</h1>
	<nav aria-label={m.navigation_site_map()} class="grid gap-5 tablet:grid-cols-2">
		<section
			aria-labelledby="site-map-main-heading"
			class="rounded-2xl border bg-surface-sidebar p-3"
		>
			<h2 id="site-map-main-heading" class="px-3 py-2 text-lg font-bold">{m.navigation_main()}</h2>
			<ul>
				{@render entry(resolve('/(app)/explore'), m.navigation_explore())}
				{@render entry(resolve('/(app)/search'), m.navigation_search())}
				{@render entry(resolve('/(app)/mentions'), m.navigation_mentions())}
				{#if data.isCourseModerator && data.currentUser?.role !== 'administrator'}
					{@render entry(resolve('/(app)/moderation'), m.navigation_moderation())}
				{/if}
			</ul>
		</section>
		<section
			aria-labelledby="site-map-profile-heading"
			class="rounded-2xl border bg-surface-sidebar p-3"
		>
			<h2 id="site-map-profile-heading" class="px-3 py-2 text-lg font-bold">
				{m.navigation_your_profile()}
			</h2>
			<ul>
				{#each PROFILE_SECTIONS as section (section)}
					{@render entry(
						resolve(PROFILE_SECTION_ROUTE_IDS[section]),
						PROFILE_SECTION_LABELS[section]()
					)}
				{/each}
			</ul>
		</section>
		<section
			aria-labelledby="site-map-courses-heading"
			class="rounded-2xl border bg-surface-sidebar p-3 tablet:col-span-2"
		>
			<h2 id="site-map-courses-heading" class="px-3 py-2 text-lg font-bold">
				{m.navigation_your_courses()}
			</h2>
			{#each data.followedCourses as course (course.id)}
				<h3 class="px-3 pt-3 font-semibold">
					<span class="font-mono text-primary">{course.code}</span> · {course.title}
				</h3>
				<ul class="grid tablet:grid-cols-2">
					{#each COURSE_CHANNELS as channel (channel)}
						{@render entry(
							resolve(COURSE_CHANNEL_ROUTE_IDS[channel], { courseId: course.id }),
							COURSE_CHANNEL_LABELS[channel](),
							`${COURSE_CHANNEL_LABELS[channel]()}, ${course.code} ${course.title}`
						)}
					{/each}
				</ul>
			{:else}
				<p class="px-3 py-2">{m.navigation_followed_courses_empty()}</p>
			{/each}
			<a
				class="inline-flex min-h-11 items-center px-3 font-semibold text-primary underline"
				href={resolve('/(app)/explore')}>{m.navigation_explore_all_courses()}</a
			>
		</section>
		{#if data.currentUser?.role === 'administrator'}
			<section
				aria-labelledby="site-map-admin-heading"
				class="rounded-2xl border bg-surface-sidebar p-3 tablet:col-span-2"
			>
				<h2 id="site-map-admin-heading" class="px-3 py-2 text-lg font-bold">
					{m.navigation_admin()}
				</h2>
				<ul class="grid tablet:grid-cols-2">
					{#each ADMIN_SECTIONS as section (section.routeId)}
						{@render entry(resolve(section.routeId), section.label())}
					{/each}
				</ul>
			</section>
		{/if}
	</nav>
</main>

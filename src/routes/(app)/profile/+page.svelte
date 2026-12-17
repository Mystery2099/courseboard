<script lang="ts">
	import { resolve } from '$app/paths';
	import MapIcon from 'lucide-svelte/icons/map';
	import { m } from '#lib/paraglide/messages.js';
	import { useClerkContext } from 'svelte-clerk';
	import ProfileHeader from '#lib/components/profile/ProfileHeader.svelte';
	import ProfileSummaryTiles from '#lib/components/profile/ProfileSummaryTiles.svelte';
	import FollowedCoursesCard from '#lib/components/profile/FollowedCoursesCard.svelte';
	import RecentPostsCard from '#lib/components/profile/RecentPostsCard.svelte';
	import AcademicHistorySection from '#lib/components/history/AcademicHistorySection.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const clerkContext = useClerkContext();
	const imageUrl = $derived(clerkContext.user?.hasImage ? clerkContext.user.imageUrl : null);
</script>

<svelte:head><title>{m.profile_title()}</title></svelte:head>

<!--
	A dashboard: summary tiles, recent posts beside followed courses, then the history across the width,
	its terms in columns on wide screens. Columns follow the width left beside the sidebar, not the window.
-->
<main class="@container mx-auto max-w-[96rem] pb-8">
	<ProfileHeader
		username={data.profile.username}
		displayName={data.profile.displayName}
		{imageUrl}
		subtitle={data.profile.primaryInstitution.name}
	/>

	<div class="flex flex-col gap-8 px-4 pt-6 desktop:px-8">
		<ProfileSummaryTiles
			initialHistory={data.history}
			initialHistoryLoadedAt={data.historyLoadedAt}
			followedCourseCount={data.followedCourses.length}
		/>
		<div class="grid gap-6 @2xl:grid-cols-2 @2xl:items-start">
			<RecentPostsCard />
			<FollowedCoursesCard courses={data.followedCourses} />
		</div>
		<AcademicHistorySection
			initialHistory={data.history}
			initialHistoryLoadedAt={data.historyLoadedAt}
			username={data.profile.username}
			primaryInstitutionId={data.profile.primaryInstitution.id}
		/>
	</div>
	<footer class="mt-6 flex justify-center border-t pt-3">
		<a
			href={resolve('/(app)/sitemap')}
			class="inline-flex min-h-11 items-center gap-2 px-3 font-semibold text-primary underline underline-offset-4"
			><MapIcon size={18} aria-hidden="true" />{m.navigation_site_map()}</a
		>
	</footer>
</main>

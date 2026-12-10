<script lang="ts">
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
	A dashboard: summary tiles, then history with followed courses and recent posts beside it. The
	columns follow the width left beside the sidebar, so the history table never gets squeezed.
-->
<main class="@container mx-auto max-w-7xl pb-8">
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
		<div class="grid gap-8 @6xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] @6xl:items-start">
			<AcademicHistorySection
				initialHistory={data.history}
				initialHistoryLoadedAt={data.historyLoadedAt}
				username={data.profile.username}
				primaryInstitutionId={data.profile.primaryInstitution.id}
			/>
			<div class="grid gap-6 @2xl:grid-cols-2 @2xl:items-start @6xl:grid-cols-1">
				<FollowedCoursesCard courses={data.followedCourses} />
				<RecentPostsCard />
			</div>
		</div>
	</div>
</main>

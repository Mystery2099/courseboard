<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { useClerkContext } from 'svelte-clerk';
	import ProfileHeader from '#lib/components/profile/ProfileHeader.svelte';
	import AcademicHistorySection from '#lib/components/history/AcademicHistorySection.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const clerkContext = useClerkContext();
	const imageUrl = $derived(clerkContext.user?.hasImage ? clerkContext.user.imageUrl : null);
</script>

<svelte:head><title>{m.profile_title()}</title></svelte:head>

<!-- One column, like other people's profiles. -->
<main class="mx-auto max-w-3xl pb-8">
	<ProfileHeader
		username={data.profile.username}
		displayName={data.profile.displayName}
		{imageUrl}
		subtitle={data.profile.primaryInstitution.name}
	/>

	<div class="px-4 pt-6 desktop:px-8">
		<AcademicHistorySection
			initialHistory={data.history}
			initialHistoryLoadedAt={data.historyLoadedAt}
			username={data.profile.username}
			primaryInstitutionId={data.profile.primaryInstitution.id}
		/>
	</div>
</main>

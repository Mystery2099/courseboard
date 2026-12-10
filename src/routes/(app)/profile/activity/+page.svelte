<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import ProfileActivitySection from '#lib/components/profile/ProfileActivitySection.svelte';
</script>

<svelte:head><title>{m.profile_activity_heading()}</title></svelte:head>

<main class="mx-auto max-w-3xl px-4 py-6 desktop:py-8">
	<ProfileActivitySection />
</main>

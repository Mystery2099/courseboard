<script lang="ts">
	import ModerationLog from '#lib/components/moderation/ModerationLog.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<main class="mx-auto w-full max-w-6xl px-4 py-8 desktop:px-10">
	<ModerationLog
		title={m.course_moderation_log_title()}
		explanation={m.course_moderation_log_explanation()}
		pageHref={resolve('/(app)/moderation')}
		query={data.query}
		log={data}
		{form}
	/>
</main>

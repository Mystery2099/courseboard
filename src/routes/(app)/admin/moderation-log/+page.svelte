<script lang="ts">
	import ModerationLog from '#lib/components/moderation/ModerationLog.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<ModerationLog
	title={m.admin_section_moderation_log()}
	explanation={m.admin_moderation_log_explanation()}
	pageHref={resolve('/(app)/admin/moderation-log')}
	query={data.query}
	log={data}
	{form}
/>

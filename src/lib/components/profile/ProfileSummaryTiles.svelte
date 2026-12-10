<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import {
		AcademicHistoryApiClient,
		academicHistoryQueryKeys
	} from '#lib/client/history/AcademicHistoryApiClient.ts';
	import type { OwnHistoryResponse } from '#lib/contracts/AcademicHistoryContract.ts';

	interface Props {
		initialHistory: OwnHistoryResponse;
		initialHistoryLoadedAt: number;
		followedCourseCount: number;
	}

	let { initialHistory, initialHistoryLoadedAt, followedCourseCount }: Props = $props();

	// The same query as the history list, so the counts change as soon as an entry does.
	const ownHistoryQuery = createQuery(() => ({
		queryKey: academicHistoryQueryKeys.own(),
		queryFn: AcademicHistoryApiClient.listOwnEntries,
		initialData: initialHistory,
		initialDataUpdatedAt: initialHistoryLoadedAt
	}));

	const entries = $derived(ownHistoryQuery.data.entries);
	const tiles = $derived([
		{
			label: m.history_status_taking(),
			count: entries.filter((entry) => entry.status === 'taking').length
		},
		{
			label: m.history_status_took(),
			count: entries.filter((entry) => entry.status === 'took').length
		},
		{
			label: m.history_status_planning(),
			count: entries.filter((entry) => entry.status === 'planning').length
		},
		{ label: m.course_space_following(), count: followedCourseCount }
	]);
</script>

<dl aria-label={m.profile_summary()} class="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
	{#each tiles as tile (tile.label)}
		<div class="flex flex-col-reverse rounded-card border bg-surface px-4 py-3">
			<dt class="text-sm text-on-surface-variant">{tile.label}</dt>
			<dd class="font-heading text-3xl font-bold">{tile.count}</dd>
		</div>
	{/each}
</dl>

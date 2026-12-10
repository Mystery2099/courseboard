<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createMutation, useQueryClient } from '@tanstack/svelte-query';
	import Check from 'lucide-svelte/icons/check';
	import Plus from 'lucide-svelte/icons/plus';
	import { CourseFollowingMutations } from '#lib/client/catalog/CourseFollowingMutations.ts';
	import { AcademicHistoryMutations } from '#lib/client/history/AcademicHistoryMutations.ts';
	import { currentTerm } from '#lib/client/history/AcademicHistoryPresentation.ts';
	import { describeRequestFailure } from '#lib/client/ErrorPresentation.ts';
	import type { OwnHistoryEntryResponse } from '#lib/contracts/AcademicHistoryContract.ts';
	import type { CourseSummaryResponse } from '#lib/contracts/CourseCatalogContract.ts';

	let {
		course,
		institutionId,
		historyEntries
	}: {
		course: CourseSummaryResponse;
		institutionId: string;
		/** The user's own entries for this course. */
		historyEntries: OwnHistoryEntryResponse[];
	} = $props();

	const queryClient = useQueryClient();
	const historyMutations = new AcademicHistoryMutations(queryClient);
	const followingMutations = new CourseFollowingMutations(queryClient);
	const term = currentTerm();

	// Only the entry this card created can be removed here. One that already existed may carry a
	// note or be visible, so it is changed from the profile.
	let createdEntryId = $state<string | null>(null);

	// Earlier attempts in other terms don't count: the step asks about this term only. Any status
	// counts, since a course holds one entry per term. The created entry counts before the history
	// list refreshes, so a second click can't record a duplicate.
	const isRecordedThisTerm = $derived(
		createdEntryId !== null ||
			historyEntries.some(
				(entry) => entry.term?.season === term.season && entry.term.year === term.year
			)
	);

	const historyMutation = createMutation(() => ({
		mutationFn: async () => {
			if (createdEntryId) {
				await historyMutations.deleteEntry(createdEntryId, () => {
					createdEntryId = null;
				});
				return;
			}
			await historyMutations.createEntry(
				{ courseId: course.id, status: 'taking', term, visibility: 'private', privateNote: '' },
				(entry) => {
					createdEntryId = entry.id;
				}
			);
		}
	}));

	const followingMutation = createMutation(() => ({
		mutationFn: () => followingMutations.setFollowing(course.id, institutionId, !course.isFollowed)
	}));
</script>

<li class="rounded-card border bg-surface p-4">
	<p class="font-mono text-sm font-semibold text-primary">{course.code}</p>
	<p class="font-semibold">{course.title}</p>
	<div class="mt-3 flex flex-wrap gap-2">
		<Button
			variant={isRecordedThisTerm ? 'tonal' : 'outlined'}
			size="compact"
			aria-pressed={isRecordedThisTerm}
			disabled={historyMutation.isPending || (isRecordedThisTerm && !createdEntryId)}
			onclick={() => historyMutation.mutate()}
		>
			{#if isRecordedThisTerm}<Check size={16} /> {m.onboarding_course_in_history()}{:else}<Plus
					size={16}
				/>
				{m.onboarding_course_add_to_history()}{/if}
		</Button>
		<Button
			variant={course.isFollowed ? 'tonal' : 'outlined'}
			size="compact"
			aria-pressed={course.isFollowed}
			disabled={followingMutation.isPending}
			onclick={() => followingMutation.mutate()}
		>
			{#if course.isFollowed}<Check size={16} />
				{m.course_space_following()}{:else}{m.course_space_follow()}{/if}
		</Button>
	</div>
	{#each [historyMutation.error, followingMutation.error] as failure, index (index)}
		{#if failure}
			<p class="mt-2 text-sm text-error" role="alert">
				{describeRequestFailure(failure, m.onboarding_course_change_failed)}
			</p>
		{/if}
	{/each}
</li>

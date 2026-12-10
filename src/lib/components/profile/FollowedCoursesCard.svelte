<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { resolve } from '$app/paths';
	import type { FollowedCourseResponse } from '#lib/contracts/CourseFollowingContract.ts';

	let { courses }: { courses: FollowedCourseResponse[] } = $props();
</script>

<section
	aria-labelledby="followed-courses-heading"
	class="overflow-hidden rounded-card border bg-surface"
>
	<h2 id="followed-courses-heading" class="px-4 pt-4 text-lg font-semibold">
		{m.navigation_your_courses()}
	</h2>
	{#if courses.length === 0}
		<p class="px-4 pt-2 pb-4 text-sm text-on-surface-variant">
			{m.navigation_followed_courses_empty()}
			<a
				class="font-semibold text-primary underline-offset-2 hover:underline"
				href={resolve('/(app)/explore')}>{m.navigation_explore_all_courses()}</a
			>
		</p>
	{:else}
		<!-- Tiles fill the card's width, so a long list spreads out when the card has room. -->
		<ul class="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-2 p-3">
			{#each courses as course (course.id)}
				<li>
					<a
						href={resolve('/(app)/courses/[courseId]', { courseId: course.id })}
						class="block h-full rounded-xl border list-row px-3 py-2 [--state-base:var(--surface)]"
					>
						<span class="block font-mono text-sm font-semibold text-primary">{course.code}</span>
						<span class="block wrap-break-word">{course.title}</span>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</section>

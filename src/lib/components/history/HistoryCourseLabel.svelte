<script lang="ts">
	import type { HistoryCourseResponse } from '#lib/contracts/AcademicHistoryContract.ts';

	let { course }: { course: HistoryCourseResponse } = $props();
</script>

<!--
	Stacked in a narrow card; once the card is wide enough the code gets its own column, as in the
	history designs. Follows the card, which may sit in a grid, rather than the screen.
-->
<span class="flex min-w-0 flex-1 flex-col @xl:flex-row @xl:items-center @xl:gap-6">
	<span class="font-mono text-sm font-semibold text-primary @xl:w-28 @xl:shrink-0"
		>{course.code}</span
	>
	<span class="min-w-0 font-semibold wrap-break-word">{course.title}</span>
</span>

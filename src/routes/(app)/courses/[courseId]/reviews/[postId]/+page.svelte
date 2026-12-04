<script lang="ts">
	import ThreadView from '#lib/components/content/ThreadView.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

{#key data.post.id}
	<ThreadView
		initialPost={data.post}
		courseCode={data.course.code}
		initialReplies={data.replies}
		linkedReply={data.linkedReply}
		initialReactions={data.reactions}
		initialLoadedAt={data.threadLoadedAt}
	/>
{/key}

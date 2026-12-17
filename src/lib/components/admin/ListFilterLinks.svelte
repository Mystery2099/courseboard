<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';

	/** Links that switch a server-rendered list between filters; the current one is marked. */
	let {
		label,
		options
	}: {
		label: string;
		/** Each `href` is already resolved. */
		options: { label: string; href: string; isCurrent: boolean }[];
	} = $props();
</script>

<nav aria-label={label} class="mt-4">
	<ul class="flex flex-wrap gap-2">
		{#each options as option (option.href)}
			<li>
				<Button
					href={option.href}
					variant={option.isCurrent ? 'filled' : 'outlined'}
					size="compact"
					aria-current={option.isCurrent ? 'page' : undefined}>{option.label}</Button
				>
			</li>
		{/each}
	</ul>
</nav>

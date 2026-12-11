<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import { FormActionSubmission } from '#lib/client/FormActionSubmission.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const adminFormSubmission = new FormActionSubmission({ updateOptions: { reset: true } });
</script>

<svelte:head><title>{m.admin_section_catalog()}</title></svelte:head>

<div class="flex flex-wrap items-center justify-between gap-4">
	<h1 class="text-headline font-bold">{m.admin_section_catalog()}</h1>
	<form method="POST" action="?/loadDemoCatalog" use:enhance={adminFormSubmission.submit}>
		<Button variant="filled" type="submit" disabled={adminFormSubmission.isPending}>
			{m.onboarding_load_demo_catalog()}
		</Button>
	</form>
</div>
<p class="mt-2 text-sm text-on-surface-variant">
	{m.admin_catalog_demo_explanation()}
</p>
{#if adminFormSubmission.failureMessage}
	<p class="mt-4 text-sm text-error" role="alert">{adminFormSubmission.failureMessage}</p>
{/if}
{#if adminFormSubmission.canShowResult && form?.demoCatalogLoad}
	<p class="mt-4 text-sm" role="status">
		{m.admin_catalog_demo_loaded({
			institutionCount: form.demoCatalogLoad.institutionsCreated,
			courseCount: form.demoCatalogLoad.coursesCreated
		})}
	</p>
{/if}
{#if data.hasMoreCourses}
	<p class="mt-4 text-sm" role="alert">
		{m.admin_catalog_truncated({ count: data.courses.length })}
	</p>
{/if}

<div class="mt-6 overflow-x-auto rounded-card border bg-surface">
	<table class="w-full text-left text-sm">
		<thead class="text-sm font-semibold text-on-surface-variant">
			<tr>
				<th scope="col" class="px-4 py-3">{m.admin_catalog_code()}</th>
				<th scope="col" class="px-4">{m.admin_catalog_name()}</th>
				<th scope="col" class="px-4">{m.admin_catalog_school()}</th>
			</tr>
		</thead>
		<tbody>
			{#each data.courses as course (course.id)}
				<tr class="border-t">
					<td class="px-4 py-3 font-mono font-semibold whitespace-nowrap">{course.code}</td>
					<td class="px-4">{course.title}</td>
					<td class="px-4 text-on-surface-variant">{course.institutionName}</td>
				</tr>
			{:else}
				<tr
					><td colspan="3" class="px-4 py-3 text-on-surface-variant">{m.admin_catalog_empty()}</td
					></tr
				>
			{/each}
		</tbody>
	</table>
</div>

<script lang="ts">
	import { createQuery } from '@tanstack/svelte-query';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import {
		CourseMembersApiClient,
		courseMembersQueryKeys
	} from '#lib/client/catalog/CourseMembersApiClient.ts';
	import type {
		CourseMemberResponse,
		CourseStaffMemberResponse
	} from '#lib/contracts/CourseMembersContract.ts';

	let { courseId }: { courseId: string } = $props();

	const membersQuery = createQuery(() => ({
		queryKey: courseMembersQueryKeys.members(courseId),
		queryFn: () => CourseMembersApiClient.listMembers(courseId),
		staleTime: 60_000
	}));

	const groups = $derived(
		membersQuery.data
			? [
					{ label: m.course_members_staff(), members: membersQuery.data.staff },
					{ label: m.course_members_taking(), members: membersQuery.data.taking },
					{ label: m.course_members_took(), members: membersQuery.data.took }
				].filter((group) => group.members.length > 0)
			: []
	);
	const hasStudents = $derived(
		(membersQuery.data?.taking.length ?? 0) + (membersQuery.data?.took.length ?? 0) > 0
	);

	function roleLabel(member: CourseMemberResponse | CourseStaffMemberResponse): string | null {
		if (!('role' in member)) return null;
		return member.role === 'administrator'
			? m.course_members_role_administrator()
			: m.course_members_role_moderator();
	}
</script>

{#if membersQuery.data}
	<!-- The last list stays on screen; a failed refresh says so quietly above it. -->
	{#if membersQuery.isError}
		<div class="mb-3 flex flex-wrap items-center gap-x-2" role="alert">
			<p class="text-sm text-error">{m.course_members_refresh_failed()}</p>
			<Button variant="text" size="compact" class="px-2" onclick={() => membersQuery.refetch()}
				>{m.common_retry()}</Button
			>
		</div>
	{/if}
	{#each groups as group (group.label)}
		<section class="mt-4 first:mt-0">
			<h3 class="text-overline text-on-surface-variant">
				{group.label} <span class="font-normal">· {group.members.length}</span>
			</h3>
			<ul class="mt-1">
				{#each group.members as member (member.username)}
					{@const role = roleLabel(member)}
					<li>
						<a
							href={resolve('/(app)/users/[username]', { username: member.username })}
							class="flex min-h-11 items-center gap-3 rounded-xl navigation-item px-2 py-1"
						>
							<UserAvatar username={member.username} displayName={member.displayName} size={32} />
							<span class="min-w-0 [overflow-wrap:anywhere]">
								<span class="block text-sm font-semibold">{member.displayName}</span>
								<span class="block text-xs text-on-surface-variant">
									@{member.username}{#if role}
										· {role}{/if}
								</span>
							</span>
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{/each}
	{#if !hasStudents}
		<p class="mt-4 text-sm text-on-surface-variant">{m.course_members_no_students()}</p>
	{:else if membersQuery.data.hasMoreStudents}
		<p class="mt-4 text-sm text-on-surface-variant">{m.course_members_more_students()}</p>
	{/if}
	<p class="mt-4 text-xs text-on-surface-variant">{m.course_members_explanation()}</p>
{:else if membersQuery.isError}
	<div role="alert">
		<p class="text-sm text-error">{m.course_members_load_failed()}</p>
		<Button
			variant="text"
			size="compact"
			class="-ms-2 mt-1 px-2"
			onclick={() => membersQuery.refetch()}>{m.common_retry()}</Button
		>
	</div>
{:else}
	<p class="text-sm text-on-surface-variant" role="status">{m.common_loading()}</p>
{/if}

<script lang="ts">
	import { navigating, page } from '$app/state';
	import { onMount } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { useClerkContext } from 'svelte-clerk';
	import { ReplyDeletions, setReplyDeletions } from '#lib/client/content/ReplyDeletions.svelte.ts';
	import { profileActivityQueryKeys } from '#lib/client/profile/ProfileActivityApiClient.ts';
	import { RealtimeConnection } from '#lib/client/realtime/RealtimeConnection.svelte.ts';
	import { setRealtimeConnectionAccessor } from '#lib/client/realtime/RealtimeConnectionContext.ts';
	import FloatingDock from '#lib/components/FloatingDock.svelte';
	import MentionNotice from '#lib/components/MentionNotice.svelte';
	import ConnectionStatusBanner from '#lib/components/ConnectionStatusBanner.svelte';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { mentionQueryKeys } from '#lib/client/content/MentionApiClient.ts';
	import { PhoneDock, setPhoneDock } from '#lib/client/navigation/PhoneDock.svelte.ts';
	import { setMessageDisplayPreferences } from '#lib/client/content/MessageDisplayPreferences.ts';
	import { BrowserTimeZone } from '#lib/client/time/BrowserTimeZone.ts';
	import SpaceRail from '#lib/components/SpaceRail.svelte';
	import { findCourseChannel } from '#lib/client/navigation/CourseChannel.ts';
	import { HotkeysProvider } from '@tanstack/svelte-hotkeys';
	import {
		KEYBOARD_SHORTCUTS,
		PAGE_SHORTCUT_SCOPE
	} from '#lib/client/hotkeys/KeyboardShortcuts.ts';
	import { setKeyboardShortcutsDialogOpener } from '#lib/client/hotkeys/KeyboardShortcutsDialogContext.ts';
	import KeyboardShortcutsDialog from '#lib/components/shortcuts/KeyboardShortcutsDialog.svelte';
	import PageNavigationShortcuts from '#lib/components/shortcuts/PageNavigationShortcuts.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const currentCourse = $derived(page.data.course ?? null);
	const currentChannel = $derived(findCourseChannel(page.route.id));
	const isExploreCurrent = $derived(page.route.id === '/(app)/explore');
	const isSearchCurrent = $derived(page.route.id === '/(app)/search');
	const isMentionsCurrent = $derived(page.route.id === '/(app)/mentions');
	const isProfileCurrent = $derived(page.route.id?.startsWith('/(app)/profile') === true);
	// Phones swap the dock for a thread's reply bar while one is on the page. Until the page is
	// interactive, the thread's data says whether it will be, so the dock doesn't flash.
	const phoneDock = new PhoneDock();
	setPhoneDock(phoneDock);
	let isHydrated = $state(false);
	onMount(() => (isHydrated = true));
	const isDockReplacedByReplyBar = $derived(
		isHydrated
			? phoneDock.isReplacedByReplyBar
			: page.params.postId !== undefined && page.data.post?.isLocked === false
	);
	const isAdministrator = $derived(data.currentUser?.role === 'administrator');
	const isModerationCurrent = $derived(page.route.id === '/(app)/moderation');

	// The layout's data isn't reloaded on navigation, so once the page is interactive, times shown
	// later start in the browser's time zone instead of the one the server first rendered.
	let browserTimeZone = $state<string | null>(null);
	setMessageDisplayPreferences({
		get showsMediaLinks() {
			return data.messageDisplay.showsMediaLinks;
		},
		get renderedTimeZone() {
			return browserTimeZone ?? data.messageDisplay.renderedTimeZone;
		}
	});
	onMount(() => {
		BrowserTimeZone.reportIfChanged(data.messageDisplay.renderedTimeZone);
		browserTimeZone = BrowserTimeZone.current();
	});

	const clerkContext = useClerkContext();
	const isSignedIn = $derived(clerkContext.isLoaded && clerkContext.session != null);
	const profile = $derived({
		...data.profile,
		imageUrl: clerkContext.user?.hasImage ? clerkContext.user.imageUrl : null
	});

	let isKeyboardShortcutsDialogOpen = $state(false);
	setKeyboardShortcutsDialogOpener({ open: () => (isKeyboardShortcutsDialogOpen = true) });

	const deletions = new ReplyDeletions(useQueryClient());
	setReplyDeletions(deletions);
	let realtimeConnection = $state<RealtimeConnection | null>(null);
	setRealtimeConnectionAccessor(() => realtimeConnection);
	$effect(() => {
		if (!isSignedIn) return;
		const connection = new RealtimeConnection(
			async () => (await clerkContext.session?.getToken()) ?? null,
			(event) => deletions.record(event)
		);
		realtimeConnection = connection;
		return () => {
			realtimeConnection = null;
			connection.close();
		};
	});

	// Mentions sent while the socket was down never arrive as events, so the list catches up instead.
	// An open course catches up on its own when it subscribes again.
	const queryClient = useQueryClient();
	let wasRealtimeDisconnected = false;
	$effect(() => {
		const status = realtimeConnection?.status;
		if (status === 'disconnected') {
			wasRealtimeDisconnected = true;
		} else if (status === 'connected' && wasRealtimeDisconnected) {
			wasRealtimeDisconnected = false;
			void queryClient.invalidateQueries({ queryKey: profileActivityQueryKeys.all });
			void queryClient.invalidateQueries({ queryKey: mentionQueryKeys.list() });
		}
	});
</script>

<HotkeysProvider appHotkeys={KEYBOARD_SHORTCUTS}>
	<KeyboardShortcutsDialog bind:open={isKeyboardShortcutsDialogOpen} />
	<MentionNotice />
	<HotkeysProvider scope={PAGE_SHORTCUT_SCOPE}>
		<PageNavigationShortcuts
			followedCourses={data.followedCourses}
			currentCourseId={currentCourse?.id ?? null}
			{currentChannel}
		/>
		<a
			href="#main-content"
			class="sr-only rounded-full bg-primary px-4 py-2 font-semibold text-on-primary focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50"
			>{m.navigation_skip_to_content()}</a
		>
		<div class="min-h-dvh desktop:flex">
			<div class="hidden desktop:block">
				<SpaceRail
					followedCourses={data.followedCourses}
					currentCourseId={currentCourse?.id ?? null}
					{isExploreCurrent}
					{isSearchCurrent}
					{isMentionsCurrent}
					{isProfileCurrent}
					{isAdministrator}
					isCourseModerator={data.isCourseModerator}
					{isModerationCurrent}
					{profile}
				/>
			</div>
			<div
				id="main-content"
				tabindex="-1"
				class={[
					'min-w-0 flex-1 outline-none desktop:pb-0',
					!isDockReplacedByReplyBar && 'pb-[calc(7rem+env(safe-area-inset-bottom))]'
				]}
			>
				<ConnectionStatusBanner realtimeStatus={realtimeConnection?.status ?? null} />
				<!-- Busy only around the page, so the banner's announcements aren't held back. -->
				<div aria-busy={navigating.to ? 'true' : undefined}>{@render children()}</div>
			</div>
			<div class={['desktop:hidden', isDockReplacedByReplyBar && 'hidden']}>
				<FloatingDock
					followedCourses={data.followedCourses}
					{currentCourse}
					{currentChannel}
					{isExploreCurrent}
					{isSearchCurrent}
					{isMentionsCurrent}
					{isProfileCurrent}
					{isAdministrator}
					isCourseModerator={data.isCourseModerator}
					{isModerationCurrent}
					{profile}
				/>
			</div>
		</div>
	</HotkeysProvider>
</HotkeysProvider>

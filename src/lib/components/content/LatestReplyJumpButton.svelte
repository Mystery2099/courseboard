<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import ArrowDown from 'lucide-svelte/icons/arrow-down';
	import { ReplyElement } from '#lib/client/content/ReplyElement.ts';
	import type { ReplyResponse } from '#lib/contracts/PostContract.ts';
	import type { ReplyJump } from '#lib/client/content/ReplyJumpNavigator.svelte.ts';
	import { ScrollTargetReveal } from '#lib/client/navigation/ScrollTargetReveal.ts';

	let {
		latestReply,
		hasMoreReplyPages,
		repliesList,
		loadingJump,
		onJump
	}: {
		latestReply: ReplyResponse | null;
		/** While more pages follow, the end of the loaded replies stands in for the latest reply. */
		hasMoreReplyPages: boolean;
		repliesList: HTMLElement | null;
		loadingJump: ReplyJump | null;
		onJump: () => void;
	} = $props();

	let isLatestReplyBelowView = $state(false);
	let isFocused = $state(false);
	let button = $state<HTMLElement | null>(null);

	// While the button shows, the page's scroll padding clears it too, so focus never lands under it.
	$effect(() => {
		const shownButton = button;
		if (!shownButton) return;
		const root = document.documentElement;
		const updateClearance = () =>
			root.style.setProperty(
				'--latest-reply-jump-clearance',
				`${window.innerHeight - shownButton.getBoundingClientRect().top + 8}px`
			);
		updateClearance();
		const pageResizeObserver = new ResizeObserver(updateClearance);
		pageResizeObserver.observe(document.body);
		window.visualViewport?.addEventListener('resize', updateClearance, { passive: true });
		return () => {
			pageResizeObserver.disconnect();
			window.visualViewport?.removeEventListener('resize', updateClearance);
			root.style.removeProperty('--latest-reply-jump-clearance');
		};
	});

	/**
	 * True in a thread over two screens long when the latest reply, or the end of the loaded replies
	 * while more pages follow, is below what the reader can see.
	 */
	function updateLatestReplyVisibility() {
		const isLongThread = document.documentElement.scrollHeight > window.innerHeight * 2;
		const anchor = hasMoreReplyPages
			? repliesList
			: latestReply && ReplyElement.find(latestReply.id);
		const anchorTop = anchor?.getBoundingClientRect()[hasMoreReplyPages ? 'bottom' : 'top'];
		isLatestReplyBelowView =
			isLongThread && anchorTop !== undefined && anchorTop > ScrollTargetReveal.visibleAreaBottom();
	}

	// The page's height also changes when the reply bar grows or the phone keyboard opens, since the
	// bar's spacer grows with both.
	$effect(() => {
		void latestReply;
		void hasMoreReplyPages;
		let frame = 0;
		const scheduleUpdate = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(updateLatestReplyVisibility);
		};
		const pageResizeObserver = new ResizeObserver(scheduleUpdate);
		pageResizeObserver.observe(document.body);
		window.addEventListener('scroll', scheduleUpdate, { passive: true });
		window.addEventListener('resize', scheduleUpdate, { passive: true });
		window.visualViewport?.addEventListener('resize', scheduleUpdate, { passive: true });
		return () => {
			cancelAnimationFrame(frame);
			pageResizeObserver.disconnect();
			window.removeEventListener('scroll', scheduleUpdate);
			window.removeEventListener('resize', scheduleUpdate);
			window.visualViewport?.removeEventListener('resize', scheduleUpdate);
		};
	});
</script>

{#if isLatestReplyBelowView || isFocused || loadingJump === 'latest-reply'}
	<!-- Fixed above the phone's reply bar or dock and the on-screen keyboard, but early in the tab order. -->
	<Button
		bind:ref={button}
		variant="tonal"
		size="compact"
		class="fixed end-4 bottom-[calc(var(--keyboard-inset,0px)+var(--docked-reply-composer-height,calc(7rem+env(safe-area-inset-bottom))))] z-20 shadow-raised desktop:end-8 desktop:bottom-8"
		aria-disabled={loadingJump !== null}
		onfocus={() => (isFocused = true)}
		onblur={() => (isFocused = false)}
		onclick={onJump}
		><ArrowDown aria-hidden="true" />{loadingJump !== null
			? m.common_loading()
			: m.thread_jump_to_latest_reply()}</Button
	>
{/if}

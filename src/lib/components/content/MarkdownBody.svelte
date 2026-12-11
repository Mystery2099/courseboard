<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import { browser } from '$app/env';
	import { MarkdownRenderer } from '#lib/markdown/MarkdownRenderer.ts';
	import { LinkPreviewResolver, type LinkPreview } from '#lib/markdown/LinkPreviewResolver.ts';
	import {
		MarkdownBodyCache,
		type CachedMarkdownBody
	} from '#lib/client/content/MarkdownBodyCache.ts';
	import { getMessageDisplayPreferences } from '#lib/client/content/MessageDisplayPreferences.ts';
	import LinkPreviewCard from './LinkPreviewCard.svelte';

	let {
		markdown,
		topHeadingLevel,
		mentionedUsernames = [],
		class: className
	}: {
		markdown: string;
		topHeadingLevel: 2 | 3;
		/** Mentions the server confirmed; text not yet sent has none, so its `@name` stays plain. */
		mentionedUsernames?: readonly string[];
		class?: ClassValue;
	} = $props();

	const preferences = getMessageDisplayPreferences();

	// Single-pass parse on both server and client, with a small browser LRU cache so reactive
	// re-renders never re-parse unchanged posts or replies.
	const renderedBody = $derived.by((): CachedMarkdownBody => {
		const showsMediaLinks = preferences.showsMediaLinks;
		const cacheKey = browser
			? `${topHeadingLevel}\0${showsMediaLinks ? 1 : 0}\0${mentionedUsernames.join(',')}\0${markdown}`
			: null;
		if (cacheKey) {
			const cached = MarkdownBodyCache.get(cacheKey);
			if (cached) return cached;
		}

		let linkPreviews: LinkPreview[] = [];
		const rendered = MarkdownRenderer.renderWithLinks(
			markdown,
			topHeadingLevel,
			mentionedUsernames,
			(links) => {
				linkPreviews = LinkPreviewResolver.resolveAll(links);
				// A bare image, GIF, or video link alone on its line shows only its preview, unless the
				// reader asked to keep the address.
				return showsMediaLinks
					? new Set()
					: LinkPreviewResolver.findReplaceableLinkAddresses(links, linkPreviews);
			}
		);

		// A preview that fails to load gives back the addresses it stood in for, unless the body still
		// shows that address elsewhere as a bare link.
		const replacedAddressesByMediaUrl =
			rendered.removedLinkAddresses.length === 0
				? LinkPreviewResolver.groupByMediaUrl([])
				: (() => {
						const shownAddresses = rendered.links
							.filter((link) => link.text === null)
							.map((link) => link.address);
						for (const removedAddress of rendered.removedLinkAddresses) {
							shownAddresses.splice(shownAddresses.indexOf(removedAddress), 1);
						}
						return LinkPreviewResolver.groupByMediaUrl(
							rendered.removedLinkAddresses.filter((address) => !shownAddresses.includes(address))
						);
					})();

		const result: CachedMarkdownBody = {
			html: rendered.html,
			linkPreviews,
			replacedAddressesByMediaUrl
		};
		if (cacheKey) MarkdownBodyCache.set(cacheKey, result);
		return result;
	});
</script>

<!-- MarkdownRenderer escapes raw HTML and refuses unsafe links and images. -->
<!-- eslint-disable-next-line svelte/no-at-html-tags -->
<div class={['markdown-body', className]}>{@html renderedBody.html}</div>
{#if renderedBody.linkPreviews.length > 0}
	<div class="mt-3 flex flex-col gap-2">
		{#each renderedBody.linkPreviews as preview (preview.sourceUrl)}
			<LinkPreviewCard
				{preview}
				replacedLinkAddresses={renderedBody.replacedAddressesByMediaUrl.get(
					LinkPreviewResolver.findMediaUrl(preview)
				) ?? []}
			/>
		{/each}
	</div>
{/if}

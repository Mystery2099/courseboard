<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import { MarkdownRenderer } from '#lib/markdown/MarkdownRenderer.ts';
	import { LinkPreviewResolver, type LinkPreview } from '#lib/markdown/LinkPreviewResolver.ts';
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
	// One parse finds the links and renders the body. A bare image, GIF, or video link alone on its
	// line shows only its preview, unless the reader asked to keep the address.
	const rendered = $derived.by(() => {
		let linkPreviews: LinkPreview[] = [];
		const body = MarkdownRenderer.renderWithLinks(
			markdown,
			topHeadingLevel,
			mentionedUsernames,
			(links) => {
				linkPreviews = LinkPreviewResolver.resolveAll(links);
				return preferences.showsMediaLinks
					? new Set()
					: LinkPreviewResolver.findReplaceableLinkAddresses(links, linkPreviews);
			}
		);
		return { ...body, linkPreviews };
	});
	const links = $derived(rendered.links);
	const linkPreviews = $derived(rendered.linkPreviews);
	// A preview that fails to load gives back the addresses it stood in for, unless the body still
	// shows that address elsewhere as a bare link.
	const replacedAddressesByMediaUrl = $derived.by(() => {
		const shownAddresses = links.filter((link) => link.text === null).map((link) => link.address);
		for (const removedAddress of rendered.removedLinkAddresses) {
			shownAddresses.splice(shownAddresses.indexOf(removedAddress), 1);
		}
		return LinkPreviewResolver.groupByMediaUrl(
			rendered.removedLinkAddresses.filter((address) => !shownAddresses.includes(address))
		);
	});
</script>

<!-- MarkdownRenderer escapes raw HTML and refuses unsafe links and images. -->
<!-- eslint-disable-next-line svelte/no-at-html-tags -->
<div class={['markdown-body', className]}>{@html rendered.html}</div>
{#if linkPreviews.length > 0}
	<div class="mt-3 flex flex-col gap-2">
		{#each linkPreviews as preview (preview.sourceUrl)}
			<LinkPreviewCard
				{preview}
				replacedLinkAddresses={replacedAddressesByMediaUrl.get(
					LinkPreviewResolver.findMediaUrl(preview)
				) ?? []}
			/>
		{/each}
	</div>
{/if}

import type { LinkPreview } from '#lib/markdown/LinkPreviewResolver.ts';

export interface CachedMarkdownBody {
	html: string;
	linkPreviews: LinkPreview[];
	replacedAddressesByMediaUrl: Map<string, string[]>;
}

const MAX_CACHE_ENTRIES = 200;

/**
 * Bounded browser-only LRU cache for rendered post/reply Markdown so reactive updates and tab
 * switches do not re-parse unchanged bodies.
 */
export class MarkdownBodyCache {
	private static readonly entries = new Map<string, CachedMarkdownBody>();

	static get(key: string): CachedMarkdownBody | undefined {
		const cached = MarkdownBodyCache.entries.get(key);
		if (!cached) return undefined;
		MarkdownBodyCache.entries.delete(key);
		MarkdownBodyCache.entries.set(key, cached);
		return cached;
	}

	static set(key: string, value: CachedMarkdownBody): void {
		if (MarkdownBodyCache.entries.size >= MAX_CACHE_ENTRIES) {
			const oldestKey = MarkdownBodyCache.entries.keys().next().value;
			if (oldestKey !== undefined) MarkdownBodyCache.entries.delete(oldestKey);
		}
		MarkdownBodyCache.entries.set(key, value);
	}
}

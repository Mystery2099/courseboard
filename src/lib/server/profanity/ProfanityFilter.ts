import { ProfanityMatcher } from './ProfanityMatcher.ts';
import {
	profanityTermRepository,
	type ProfanityTermRepository
} from './ProfanityTermRepository.ts';

/** A submitted field uses a blocked term; `term` is the term as stored, `field` the field's name. */
export class BlockedTermError extends Error {
	constructor(
		readonly term: string,
		readonly field: string
	) {
		super(`Remove "${term}" and try again.`);
	}
}

/** The fields one submission asks to publish, by name: names and titles, then Markdown bodies. */
export interface FilteredSubmission {
	plainTextFields?: Readonly<Record<string, string | undefined>>;
	markdownFields?: Readonly<Record<string, string | undefined>>;
}

/**
 * Checks new and edited titles, bodies, and names against the administrators' term list. The list
 * is cached in memory until an administrator changes it, which suits the single server process.
 * Existing content is never rechecked.
 */
export class ProfanityFilter {
	private cachedMatcher: Promise<ProfanityMatcher> | null = null;

	constructor(private readonly terms: ProfanityTermRepository) {}

	/** Throws `BlockedTermError` for the first blocked term the submission uses. Absent fields pass. */
	async requireAllowed({
		plainTextFields = {},
		markdownFields = {}
	}: FilteredSubmission): Promise<void> {
		const matcher = await this.matcher();
		for (const [field, text] of Object.entries(plainTextFields)) {
			const term = text === undefined ? null : matcher.findBlockedTerm(text);
			if (term) throw new BlockedTermError(term, field);
		}
		for (const [field, markdown] of Object.entries(markdownFields)) {
			const term = markdown === undefined ? null : matcher.findBlockedTermInMarkdown(markdown);
			if (term) throw new BlockedTermError(term, field);
		}
	}

	/** Each attached image's description, as a field of its own, since screen readers announce it. */
	static imageDescriptionFields(images: readonly { altText: string }[]): Record<string, string> {
		return Object.fromEntries(
			images.map((image, index) => [`images.${index}.altText`, image.altText])
		);
	}

	/** Called after every change, so the next check reads the list again. */
	invalidate(): void {
		this.cachedMatcher = null;
	}

	private matcher(): Promise<ProfanityMatcher> {
		if (this.cachedMatcher) return this.cachedMatcher;
		const loading = this.terms.findAll().then((terms) => {
			const textsOf = (kind: string) =>
				terms.filter((term) => term.kind === kind).map((term) => term.text);
			return new ProfanityMatcher(textsOf('blocked'), textsOf('allowed'));
		});
		this.cachedMatcher = loading;
		// A failed read isn't kept, so the next check tries again.
		loading.catch(() => {
			if (this.cachedMatcher === loading) this.cachedMatcher = null;
		});
		return loading;
	}
}

export const profanityFilter = new ProfanityFilter(profanityTermRepository);

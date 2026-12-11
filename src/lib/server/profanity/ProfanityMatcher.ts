import { MarkdownRenderer } from '#lib/markdown/MarkdownRenderer.ts';

/**
 * Finds blocked terms used as whole words, ignoring case. Letters and combining marks make up words,
 * so `class` doesn't contain `ass`, while digits and underscores separate them, so `bad_word1`
 * contains `bad` and `word`. An occurrence inside a longer allowed phrase, such as `Moby Dick`, is
 * fine. Email addresses are exempt. Accents are kept, since removing them would turn Spanish words
 * into different ones.
 */
export class ProfanityMatcher {
	/**
	 * The characters an address's local part may use, then a domain. Other punctuation ends it, so
	 * `a@b.com,word` still reads `word`. The standard's length limits keep a long run without a
	 * domain from being rescanned at every position.
	 */
	private static readonly EMAIL_ADDRESS_PATTERN =
		/[\p{L}\p{N}!#$%&'*+/=?^_`{|}~.-]{1,64}@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63}){1,8}/u;

	private readonly blockedPattern: RegExp | null;
	private readonly allowedPattern: RegExp | null;

	constructor(blockedTerms: readonly string[], allowedPhrases: readonly string[]) {
		this.blockedPattern = ProfanityMatcher.compileCombined(blockedTerms);
		this.allowedPattern = ProfanityMatcher.compileCombined(allowedPhrases);
	}

	/**
	 * Lowercase NFKC, so full-width and other compatibility letters read as ordinary ones, without
	 * invisible characters such as format marks and grapheme joiners, and with each run of spaces as
	 * one space.
	 */
	static normalize(text: string): string {
		return text
			.normalize('NFKC')
			.replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '')
			.toLowerCase()
			.replace(/\s+/g, ' ');
	}

	/** The first blocked term `text` uses outside an allowed phrase, or null. */
	findBlockedTerm(text: string): string | null {
		if (!this.blockedPattern) return null;
		const normalizedText = ProfanityMatcher.normalize(text);
		// Looking for addresses only where there's an `@` keeps long text without one quick.
		const runs = normalizedText.includes('@')
			? normalizedText.split(ProfanityMatcher.EMAIL_ADDRESS_PATTERN)
			: [normalizedText];
		for (const run of runs) {
			const term = this.findBlockedTermInRun(run);
			if (term) return term;
		}
		return null;
	}

	/** Like `findBlockedTerm`, reading only the prose: code and bare web addresses are exempt too. */
	findBlockedTermInMarkdown(markdown: string): string | null {
		if (!this.blockedPattern) return null;
		for (const run of MarkdownRenderer.toFilteredProse(markdown)) {
			const term = this.findBlockedTerm(run);
			if (term) return term;
		}
		return null;
	}

	private findBlockedTermInRun(normalizedText: string): string | null {
		if (!this.blockedPattern) return null;
		let allowedRanges: [number, number][] | null = null;
		for (const match of normalizedText.matchAll(this.blockedPattern)) {
			const term = match[1];
			const start = match.index;
			const end = start + term.length;
			if (!this.allowedPattern) return term;
			// Allowed phrases are scanned only when a blocked term actually occurs in this run.
			allowedRanges ??= ProfanityMatcher.findRanges(this.allowedPattern, normalizedText);
			// Only a longer allowed phrase covers an occurrence, so a word on both lists stays blocked.
			const isCovered = allowedRanges.some(
				([allowedStart, allowedEnd]) =>
					allowedStart <= start && end <= allowedEnd && allowedEnd - allowedStart > end - start
			);
			if (!isCovered) return term;
		}
		return null;
	}

	/**
	 * Combines every phrase into one alternation, longest first, so a single pass checks the whole
	 * list and a longer phrase at the same position always wins over its prefix.
	 */
	private static compileCombined(phrases: readonly string[]): RegExp | null {
		const normalized = [
			...new Set(phrases.map((phrase) => ProfanityMatcher.normalize(phrase.trim())).filter(Boolean))
		].sort((first, second) => second.length - first.length);
		if (normalized.length === 0) return null;
		const alternation = normalized
			.map((text) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'))
			.join('|');
		// A lookahead finds overlapping occurrences too.
		return new RegExp(`(?<![\\p{L}\\p{M}])(?=((?:${alternation}))(?![\\p{L}\\p{M}]))`, 'gu');
	}

	private static findRanges(pattern: RegExp, text: string): [number, number][] {
		return Array.from(text.matchAll(pattern), (match) => [
			match.index,
			match.index + match[1].length
		]);
	}
}

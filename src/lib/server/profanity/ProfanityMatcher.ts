import { MarkdownRenderer } from '#lib/markdown/MarkdownRenderer.ts';

interface CompiledPhrase {
	text: string;
	pattern: RegExp;
}

/**
 * Finds blocked terms used as whole words, ignoring case. Letters and combining marks make up words,
 * so `class` doesn't contain `ass`, while digits and underscores separate them, so `bad_word1`
 * contains `bad` and `word`. An occurrence inside an allowed phrase, such as `Moby Dick`, is fine.
 * Accents are kept, since removing them would turn Spanish words into different ones.
 */
export class ProfanityMatcher {
	private readonly blockedTerms: CompiledPhrase[];
	private readonly allowedPhrases: CompiledPhrase[];

	constructor(blockedTerms: readonly string[], allowedPhrases: readonly string[]) {
		this.blockedTerms = blockedTerms.map(ProfanityMatcher.compile);
		this.allowedPhrases = allowedPhrases.map(ProfanityMatcher.compile);
	}

	/**
	 * Lowercase NFKC, so full-width and other compatibility letters read as ordinary ones, without
	 * invisible format characters and with each run of spaces as one space.
	 */
	static normalize(text: string): string {
		return text
			.normalize('NFKC')
			.replace(/\p{Cf}/gu, '')
			.toLowerCase()
			.replace(/\s+/g, ' ');
	}

	/** The first blocked term `text` uses outside an allowed phrase, or null. */
	findBlockedTerm(text: string): string | null {
		if (this.blockedTerms.length === 0) return null;
		const normalizedText = ProfanityMatcher.normalize(text);
		const allowedRanges = this.allowedPhrases.flatMap((phrase) =>
			ProfanityMatcher.findRanges(phrase.pattern, normalizedText)
		);
		for (const term of this.blockedTerms) {
			const isUsed = ProfanityMatcher.findRanges(term.pattern, normalizedText).some(
				([start, end]) =>
					!allowedRanges.some(
						([allowedStart, allowedEnd]) => allowedStart <= start && end <= allowedEnd
					)
			);
			if (isUsed) return term.text;
		}
		return null;
	}

	/** Like `findBlockedTerm`, reading only the prose: code, link addresses, and bare addresses are exempt. */
	findBlockedTermInMarkdown(markdown: string): string | null {
		if (this.blockedTerms.length === 0) return null;
		return this.findBlockedTerm(MarkdownRenderer.toFilteredProse(markdown));
	}

	private static compile(phrase: string): CompiledPhrase {
		const text = ProfanityMatcher.normalize(phrase.trim());
		const escaped = text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
		return {
			text,
			pattern: new RegExp(`(?<![\\p{L}\\p{M}])${escaped}(?![\\p{L}\\p{M}])`, 'gu')
		};
	}

	private static findRanges(pattern: RegExp, text: string): [number, number][] {
		return Array.from(text.matchAll(pattern), (match) => [
			match.index,
			match.index + match[0].length
		]);
	}
}

import { describe, expect, it } from 'vitest';
import { ProfanityMatcher } from './ProfanityMatcher.ts';

describe('profanity matcher', () => {
	const matcher = new ProfanityMatcher(
		['darn', 'heck', 'coño', 'dang-it'],
		['darn tough', 'what the heck']
	);

	it('matches whole words in any capitalization, never part of a longer word', () => {
		expect(matcher.findBlockedTerm('Well, DARN.')).toBe('darn');
		expect(matcher.findBlockedTerm('darn_it99')).toBe('darn');
		expect(matcher.findBlockedTerm('ｄａｒｎ')).toBe('darn');
		expect(matcher.findBlockedTerm('d​arn')).toBe('darn');
		expect(matcher.findBlockedTerm('darned hecks checked')).toBeNull();
		expect(matcher.findBlockedTerm('Un cono de helado')).toBeNull();
		expect(matcher.findBlockedTerm('Dang-it, again')).toBe('dang-it');
	});

	it('allows a blocked word inside an allowed phrase, but not elsewhere', () => {
		expect(matcher.findBlockedTerm('These boots are Darn  Tough.')).toBeNull();
		expect(matcher.findBlockedTerm('What the heck, darn tough')).toBeNull();
		expect(matcher.findBlockedTerm('darn tough, darn it')).toBe('darn');
		expect(new ProfanityMatcher(['darn'], ['darn']).findBlockedTerm('darn')).toBe('darn');
		expect(new ProfanityMatcher(['darn', 'darn it'], ['darn it']).findBlockedTerm('darn it')).toBe(
			'darn it'
		);
		expect(
			new ProfanityMatcher(['darn', 'darn it'], ['darn it all']).findBlockedTerm('darn it all')
		).toBeNull();
	});

	it('exempts Markdown code and bare addresses, but not formatted prose or link text', () => {
		const exempt =
			'Run `darn --help`.\n\n```\nheck()\n```\n\nhttps://darn.example and heck@example.com';
		expect(matcher.findBlockedTermInMarkdown(exempt)).toBeNull();
		expect(matcher.findBlockedTermInMarkdown('**da**rn')).toBe('darn');
		expect(matcher.findBlockedTermInMarkdown('[heck](https://example.com)')).toBe('heck');
		expect(matcher.findBlockedTermInMarkdown('da`x`rn')).toBeNull();
		expect(matcher.findBlockedTermInMarkdown('darn `x` tough')).toBe('darn');
		expect(matcher.findBlockedTerm('Mail darn!lab@example.com')).toBeNull();
		expect(matcher.findBlockedTerm('alice@example.com,Darn')).toBe('darn');
		expect(matcher.findBlockedTermInMarkdown('d![ar](https://example.com)n')).toBe('darn');
	});
});

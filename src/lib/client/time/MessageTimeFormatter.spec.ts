import { describe, expect, it } from 'vitest';
import { MessageTimeFormatter } from './MessageTimeFormatter.ts';

describe('Message time formatter', () => {
	const formatter = new MessageTimeFormatter('en-US', 'America/New_York');
	const now = Date.parse('2026-12-06T08:43:00Z');

	it('shows the time today, "Yesterday at" the day before, and the date otherwise', () => {
		expect(formatter.format('2026-12-06T08:43:00Z', now)).toBe('3:43 AM');
		expect(formatter.format('2026-12-05T19:37:00Z', now)).toBe('Yesterday at 2:37 PM');
		expect(formatter.format('2026-12-03T21:33:00Z', now)).toBe('12/3/26, 4:33 PM');
	});

	it('counts days in the reader’s time zone, not UTC', () => {
		// 2:00 UTC on Dec 6 is still 9:00 PM on Dec 5 in New York.
		expect(formatter.format('2026-12-06T02:00:00Z', now)).toBe('Yesterday at 9:00 PM');
	});
});

import type { Cookies } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { ReaderTimeZone } from './ReaderTimeZone.ts';

const cookiesWith = (timeZone?: string) => ({ get: () => timeZone }) as unknown as Cookies;

describe('Reader time zone', () => {
	it('reads any spelling of a zone as its canonical name', () => {
		expect(ReaderTimeZone.read(cookiesWith('AMERICA/new_york'))).toBe('America/New_York');
	});

	it('falls back to UTC for a missing, empty, or unknown zone', () => {
		for (const timeZone of [undefined, '', 'Not/AZone']) {
			expect(ReaderTimeZone.read(cookiesWith(timeZone))).toBe('UTC');
		}
	});
});

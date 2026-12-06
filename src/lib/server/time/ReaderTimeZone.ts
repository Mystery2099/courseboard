import type { Cookies } from '@sveltejs/kit';
import { TIME_ZONE_COOKIE_NAME } from '#lib/contracts/TimeZoneContract.ts';

/** The time zone the reader's browser reported, or UTC until it has. */
export class ReaderTimeZone {
	static readonly FALLBACK = 'UTC';

	static read(cookies: Cookies): string {
		const timeZone = cookies.get(TIME_ZONE_COOKIE_NAME);
		return timeZone && ReaderTimeZone.isSupported(timeZone) ? timeZone : ReaderTimeZone.FALLBACK;
	}

	private static isSupported(timeZone: string): boolean {
		try {
			new Intl.DateTimeFormat('en', { timeZone });
			return true;
		} catch {
			return false;
		}
	}
}

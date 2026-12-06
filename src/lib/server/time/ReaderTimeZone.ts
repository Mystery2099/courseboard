import type { Cookies } from '@sveltejs/kit';
import { TIME_ZONE_COOKIE_NAME } from '#lib/contracts/TimeZoneContract.ts';

/** The time zone the reader's browser reported, or UTC until it has. */
export class ReaderTimeZone {
	static readonly FALLBACK = 'UTC';

	static read(cookies: Cookies): string {
		const timeZone = cookies.get(TIME_ZONE_COOKIE_NAME);
		return (timeZone ? ReaderTimeZone.canonicalize(timeZone) : null) ?? ReaderTimeZone.FALLBACK;
	}

	/**
	 * The zone's canonical name, or null for one `Intl` doesn't know. Zone names match in any case,
	 * so this keeps each zone to one spelling, and formatters cached per zone to a fixed set.
	 */
	private static canonicalize(timeZone: string): string | null {
		try {
			return new Intl.DateTimeFormat('en', { timeZone }).resolvedOptions().timeZone;
		} catch {
			return null;
		}
	}
}

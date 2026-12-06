import { TIME_ZONE_COOKIE_NAME } from '#lib/contracts/TimeZoneContract.ts';

const ONE_YEAR_SECONDS = 365 * 86_400;

/** The time zone the browser shows times in, which the server learns through a cookie. */
export class BrowserTimeZone {
	static current(): string {
		return Intl.DateTimeFormat().resolvedOptions().timeZone;
	}

	/** Remembers the browser's time zone for the server when it differs from the one it used. */
	static reportIfChanged(renderedTimeZone: string): void {
		const timeZone = BrowserTimeZone.current();
		if (timeZone === renderedTimeZone) return;
		document.cookie = `${TIME_ZONE_COOKIE_NAME}=${encodeURIComponent(timeZone)}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
	}
}

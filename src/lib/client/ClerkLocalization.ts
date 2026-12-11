import type { Locale } from '#lib/paraglide/runtime.js';

export type ClerkLocalization = typeof import('@clerk/localizations/es-ES').esES;

/**
 * Non-English Clerk localizations loaded on demand. Clerk already defaults to `en-US`, so English
 * downloads no localization bundle and other locales only load their own dictionary.
 */
const CLERK_LOCALIZATION_LOADERS: Record<
	Exclude<Locale, 'en'>,
	() => Promise<ClerkLocalization>
> = {
	es: () => import('@clerk/localizations/es-ES').then((module) => module.esES)
};

export async function loadClerkLocalization(
	locale: Locale
): Promise<ClerkLocalization | undefined> {
	if (locale === 'en') return undefined;
	return CLERK_LOCALIZATION_LOADERS[locale]();
}

/** Decodes Clerk's Frontend API origin from the publishable key for `<link rel="preconnect">`. */
export function resolveClerkPreconnectOrigin(publishableKey: string | undefined): string | null {
	const match = /^pk_(?:test|live)_([A-Za-z0-9+/=]+)$/.exec(publishableKey ?? '');
	if (!match) return null;
	try {
		const decoded = atob(match[1]);
		if (!decoded.endsWith('$')) return null;
		const host = decoded.slice(0, -1);
		return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(host) ? `https://${host}` : null;
	} catch {
		return null;
	}
}

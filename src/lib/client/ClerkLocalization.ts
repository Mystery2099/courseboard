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

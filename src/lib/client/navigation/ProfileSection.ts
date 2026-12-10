import { m } from '#lib/paraglide/messages.js';
import Activity from 'lucide-svelte/icons/activity';
import LayoutGrid from 'lucide-svelte/icons/layout-grid';
import SlidersHorizontal from 'lucide-svelte/icons/sliders-horizontal';
import UserCog from 'lucide-svelte/icons/user-cog';

/** The pages of the profile space, in display order, as a course space lists its channels. */
export const PROFILE_SECTIONS = ['overview', 'activity', 'account', 'preferences'] as const;

export type ProfileSection = (typeof PROFILE_SECTIONS)[number];

/** Message functions, so each label is read in the locale of the current request. */
export const PROFILE_SECTION_LABELS: Record<ProfileSection, () => string> = {
	overview: m.profile_section_overview,
	activity: m.profile_section_activity,
	account: m.profile_section_account,
	preferences: m.profile_section_preferences
};

/** Shown beside each section name. Always decorative. */
export const PROFILE_SECTION_ICONS: Record<ProfileSection, typeof LayoutGrid> = {
	overview: LayoutGrid,
	activity: Activity,
	account: UserCog,
	preferences: SlidersHorizontal
};

export const PROFILE_SECTION_ROUTE_IDS = {
	overview: '/(app)/profile',
	activity: '/(app)/profile/activity',
	account: '/(app)/profile/account',
	preferences: '/(app)/profile/preferences'
} as const satisfies Record<ProfileSection, string>;

/** The section a route belongs to, or null outside the profile space. */
export function findProfileSection(routeId: string | null): ProfileSection | null {
	return PROFILE_SECTIONS.find((section) => PROFILE_SECTION_ROUTE_IDS[section] === routeId) ?? null;
}

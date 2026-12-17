import { m } from '#lib/paraglide/messages.js';

/** The pages of the admin space, in display order, with message functions so each label follows the request's locale. */
export const ADMIN_SECTIONS = [
	{
		label: m.admin_section_invitations,
		routeId: '/(app)/admin/invitations'
	},
	{
		label: m.admin_section_catalog,
		routeId: '/(app)/admin/catalog'
	},
	{
		label: m.admin_section_moderators,
		routeId: '/(app)/admin/moderators'
	},
	{
		label: m.admin_section_moderation_log,
		routeId: '/(app)/admin/moderation-log'
	},
	{
		label: m.admin_section_images,
		routeId: '/(app)/admin/images'
	},
	{
		label: m.admin_section_word_filter,
		routeId: '/(app)/admin/word-filter'
	}
] as const;

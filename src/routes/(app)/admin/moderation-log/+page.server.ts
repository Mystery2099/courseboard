import { AccessGuard } from '#lib/server/access/AccessGuard.ts';
import { ModerationLogPage } from '#lib/server/moderation/ModerationLogPage.ts';
import { moderationLogService } from '#lib/server/moderation/ModerationLogService.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const administrator = AccessGuard.requireAdministrator(locals);
	const query = ModerationLogPage.readQuery(url);
	return { query, ...(await moderationLogService.listActions(query, administrator)) };
};

export const actions: Actions = {
	restore: async ({ locals, request }) =>
		ModerationLogPage.restore(request, AccessGuard.requireAdministrator(locals))
};

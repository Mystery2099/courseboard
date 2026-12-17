import { AccessDeniedError } from '#lib/server/access/AccessPolicy.ts';
import { AccessGuard } from '#lib/server/access/AccessGuard.ts';
import { ModerationLogPage } from '#lib/server/moderation/ModerationLogPage.ts';
import { moderationLogService } from '#lib/server/moderation/ModerationLogService.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const moderator = AccessGuard.requireAdmittedUser(locals);
	const query = ModerationLogPage.readQuery(url);
	try {
		return { query, ...(await moderationLogService.listAssignedCourseActions(query, moderator)) };
	} catch (cause) {
		if (cause instanceof AccessDeniedError) AccessGuard.deny(cause);
		throw cause;
	}
};

export const actions: Actions = {
	restore: async ({ locals, request }) =>
		ModerationLogPage.restore(request, AccessGuard.requireAdmittedUser(locals))
};

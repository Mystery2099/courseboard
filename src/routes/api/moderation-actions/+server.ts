import { json } from '@sveltejs/kit';
import { apiResponse, requireApiIdentity } from '#lib/server/http/ApiResponse.ts';
import { moderationLogService } from '#lib/server/moderation/ModerationLogService.ts';
import type { RequestHandler } from './$types';

/** The newest moderation actions. Administrators only. */
export const GET: RequestHandler = ({ locals }) =>
	apiResponse(async () => {
		requireApiIdentity(locals);
		return json(await moderationLogService.listActions(locals.currentUser));
	});

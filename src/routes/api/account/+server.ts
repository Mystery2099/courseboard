import {
	apiError,
	apiResponse,
	requireApiIdentity,
	requireSameOriginWrite
} from '#lib/server/http/ApiResponse.ts';
import { accountDeletionService } from '#lib/server/users/AccountDeletionService.ts';
import type { RequestHandler } from './$types';

/** Deletes the caller's own account; their posts, replies, and reviews stay as "Deleted user". */
export const DELETE: RequestHandler = ({ locals, request }) =>
	apiResponse(async () => {
		requireApiIdentity(locals);
		requireSameOriginWrite(request);
		const isDeleted = await accountDeletionService.deleteOwnAccount(locals.currentUser);
		return isDeleted
			? new Response(null, { status: 204 })
			: apiError(404, 'user-not-found', 'This account was already deleted.');
	});

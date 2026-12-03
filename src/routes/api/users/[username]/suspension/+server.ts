import {
	apiError,
	apiResponse,
	readApiJson,
	requireApiIdentity,
	requireSameOriginWrite
} from '#lib/server/http/ApiResponse.ts';
import { accountSuspensionService } from '#lib/server/users/AccountSuspensionService.ts';
import type { RequestHandler } from './$types';

function toResponse(isChanged: boolean): Response {
	return isChanged
		? new Response(null, { status: 204 })
		: apiError(404, 'user-not-found', 'This user does not exist.');
}

/** Suspends the member. Administrators only. */
export const PUT: RequestHandler = ({ locals, params, request }) =>
	apiResponse(async () => {
		requireApiIdentity(locals);
		await readApiJson(request);
		return toResponse(
			await accountSuspensionService.setSuspended(params.username, true, locals.currentUser)
		);
	});

/** Reinstates the member. Administrators only. */
export const DELETE: RequestHandler = ({ locals, params, request }) =>
	apiResponse(async () => {
		requireApiIdentity(locals);
		requireSameOriginWrite(request);
		return toResponse(
			await accountSuspensionService.setSuspended(params.username, false, locals.currentUser)
		);
	});

import { postService } from '#lib/server/content/PostService.ts';
import {
	apiResponse,
	readApiJson,
	requireApiIdentity,
	requireSameOriginWrite
} from '#lib/server/http/ApiResponse.ts';
import { postNotFound } from '../../PostApiErrors.ts';
import type { RequestHandler } from './$types';

/** Removes the post with a reason. The course's moderators and administrators only. */
export const PUT: RequestHandler = ({ locals, params, request }) =>
	apiResponse(async () => {
		requireApiIdentity(locals);
		const body = await readApiJson(request);
		const isRemoved = await postService.removePost(params.postId, body, locals.currentUser);
		return isRemoved ? new Response(null, { status: 204 }) : postNotFound();
	});

/** Restores a removed post. The course's moderators and administrators only. */
export const DELETE: RequestHandler = ({ locals, params, request }) =>
	apiResponse(async () => {
		requireApiIdentity(locals);
		requireSameOriginWrite(request);
		const isRestored = await postService.restorePost(params.postId, locals.currentUser);
		return isRestored ? new Response(null, { status: 204 }) : postNotFound();
	});

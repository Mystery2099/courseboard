import { STORED_IMAGE_MIME_TYPE } from '#lib/contracts/ImageContract.ts';
import { AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import { apiError, apiResponse, requireApiIdentity } from '#lib/server/http/ApiResponse.ts';
import { imageService } from '#lib/server/media/ImageService.ts';
import type { RequestHandler } from './$types';

/**
 * An attached image's bytes. Access is checked on every request and nothing is cached, so an image
 * stops loading as soon as its post is removed.
 */
export const GET: RequestHandler = ({ locals, params }) =>
	apiResponse(async () => {
		requireApiIdentity(locals);
		const actor = AccessPolicy.requireAdmittedUser(locals.currentUser);
		const content = await imageService.openImage(params.imageId, actor);
		if (!content) return apiError(404, 'image-not-found', 'This image does not exist.');
		return new Response(content, { headers: { 'content-type': STORED_IMAGE_MIME_TYPE } });
	});

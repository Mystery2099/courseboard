import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { postIdSchema } from '#lib/contracts/PostContract.ts';
import type { ErrorCode } from '#lib/contracts/ErrorContract.ts';
import { AccessGuard } from '#lib/server/access/AccessGuard.ts';
import { postService } from '#lib/server/content/PostService.ts';
import { FormActionBody } from '#lib/server/http/FormActionBody.ts';
import { moderationLogService } from '#lib/server/moderation/ModerationLogService.ts';
import type { Actions, PageServerLoad } from './$types';

const restorePostSchema = z.object({ postId: postIdSchema });

export const load: PageServerLoad = async ({ locals }) => {
	const administrator = AccessGuard.requireAdministrator(locals);
	return moderationLogService.listActions(administrator);
};

export const actions: Actions = {
	restore: async ({ locals, request }) => {
		const administrator = AccessGuard.requireAdministrator(locals);
		const parsed = restorePostSchema.safeParse(
			Object.fromEntries(await FormActionBody.read(request))
		);
		if (!parsed.success) return fail(400, { restoreError: 'invalid-input' satisfies ErrorCode });

		if (!(await postService.restorePost(parsed.data.postId, administrator))) {
			return fail(404, { restoreError: 'post-not-found' satisfies ErrorCode });
		}
		return { restoredPostId: parsed.data.postId };
	}
};

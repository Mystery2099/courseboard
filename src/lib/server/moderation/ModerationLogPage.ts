import { fail, type ActionFailure } from '@sveltejs/kit';
import { z } from 'zod';
import type { ErrorCode } from '#lib/contracts/ErrorContract.ts';
import {
	moderationActionListQuerySchema,
	type ModerationActionListQuery
} from '#lib/contracts/ModerationContract.ts';
import { postIdSchema } from '#lib/contracts/PostContract.ts';
import { AccessDeniedError } from '#lib/server/access/AccessPolicy.ts';
import { postService } from '#lib/server/content/PostService.ts';
import { FormActionBody } from '#lib/server/http/FormActionBody.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';

const restorePostSchema = z.object({ postId: postIdSchema });

/** What the administrator's and the course moderator's log pages share. */
export class ModerationLogPage {
	/** An unreadable filter or cursor opens the newest page of every action. */
	static readQuery(url: URL): ModerationActionListQuery {
		const parsed = moderationActionListQuerySchema.safeParse(Object.fromEntries(url.searchParams));
		return parsed.success ? parsed.data : { filter: 'all' };
	}

	/** Restores through the post service, which checks the moderator's course. */
	static async restore(
		request: Request,
		moderator: ApplicationUser
	): Promise<{ restoredPostId: string } | ActionFailure<{ restoreError: ErrorCode }>> {
		const parsed = restorePostSchema.safeParse(
			Object.fromEntries(await FormActionBody.read(request))
		);
		if (!parsed.success) return fail(400, { restoreError: 'invalid-input' });

		try {
			if (!(await postService.restorePost(parsed.data.postId, moderator))) {
				return fail(404, { restoreError: 'post-not-found' });
			}
		} catch (cause) {
			if (cause instanceof AccessDeniedError) return fail(403, { restoreError: cause.code });
			throw cause;
		}
		return { restoredPostId: parsed.data.postId };
	}
}

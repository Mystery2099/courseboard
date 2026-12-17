import { fail, type ActionFailure } from '@sveltejs/kit';
import { z } from 'zod';
import type { ErrorCode } from '#lib/contracts/ErrorContract.ts';
import {
	moderationActionListQuerySchema,
	type ModerationActionListQuery
} from '#lib/contracts/ModerationContract.ts';
import { objectIdSchema } from '#lib/contracts/ApiContract.ts';
import { postIdSchema } from '#lib/contracts/PostContract.ts';
import { AccessDeniedError } from '#lib/server/access/AccessPolicy.ts';
import { postService } from '#lib/server/content/PostService.ts';
import { FormActionBody } from '#lib/server/http/FormActionBody.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { moderationLogService } from './ModerationLogService.ts';

const restorePostSchema = z.object({ postId: postIdSchema, removalActionId: objectIdSchema });

/** What the administrator's and the course moderator's log pages share. */
export class ModerationLogPage {
	/** An unreadable filter or cursor opens the newest page of every action. */
	static readQuery(url: URL): ModerationActionListQuery {
		const parsed = moderationActionListQuerySchema.safeParse(Object.fromEntries(url.searchParams));
		return parsed.success ? parsed.data : { filter: 'all' };
	}

	/**
	 * Restores through the post service, which checks the moderator's course, only while the removal
	 * the row showed is still the post's current one. The restore's own update matches that removal's
	 * time, so a page left open can't undo a removal made since, for another reason.
	 */
	static async restore(
		request: Request,
		moderator: ApplicationUser
	): Promise<{ restoredPostId: string } | ActionFailure<{ restoreError: ErrorCode }>> {
		const parsed = restorePostSchema.safeParse(
			Object.fromEntries(await FormActionBody.read(request))
		);
		if (!parsed.success) return fail(400, { restoreError: 'invalid-input' });

		const { postId, removalActionId } = parsed.data;
		const removedAt = await moderationLogService.findRemovalTime(
			removalActionId,
			postId,
			moderator
		);
		if (!removedAt) return fail(404, { restoreError: 'post-not-found' });
		try {
			if (!(await postService.restorePost(postId, moderator, removedAt))) {
				return fail(409, { restoreError: 'removal-outdated' });
			}
		} catch (cause) {
			if (cause instanceof AccessDeniedError) return fail(403, { restoreError: cause.code });
			throw cause;
		}
		return { restoredPostId: postId };
	}
}

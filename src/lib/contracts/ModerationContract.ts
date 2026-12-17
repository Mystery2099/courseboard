import { z } from 'zod';
import { MULTILINE_TEXT_PATTERN, timestampIdCursorSchema } from './ApiContract.ts';
import type { ValidationErrorCode } from './ErrorContract.ts';
import type { PostKind } from './PostContract.ts';
import { ApiEndpoint } from './ApiEndpoint.ts';

/** The same list the report dialog offers, so a report's reason can become the removal's. */
export const REMOVAL_REASONS = [
	'spam',
	'harassment',
	'exam-answers',
	'personal-information',
	'other'
] as const;
export type RemovalReason = (typeof REMOVAL_REASONS)[number];

export const REMOVAL_NOTE_MAX_LENGTH = 500;

/** Seen by moderators and administrators only. A note is required when the reason is `other`. */
export const removePostSchema = z
	.object({
		reason: z.enum(REMOVAL_REASONS),
		note: z
			.string()
			.trim()
			.max(REMOVAL_NOTE_MAX_LENGTH, 'text-too-long' satisfies ValidationErrorCode)
			.regex(MULTILINE_TEXT_PATTERN, 'control-characters' satisfies ValidationErrorCode)
			.optional()
			.transform((note) => note || null)
	})
	.refine((request) => request.reason !== 'other' || request.note !== null, {
		message: 'removal-note-required' satisfies ValidationErrorCode,
		path: ['note']
	});
export type RemovePostRequest = z.input<typeof removePostSchema>;
export type ParsedRemovePostRequest = z.output<typeof removePostSchema>;

export const MODERATION_ACTION_KINDS = [
	'post-removed',
	'post-restored',
	'post-locked',
	'post-unlocked',
	'member-suspended',
	'member-reinstated'
] as const;
export type ModerationActionKind = (typeof MODERATION_ACTION_KINDS)[number];

export interface ModerationActionResponse {
	id: string;
	kind: ModerationActionKind;
	/** Null when the account was deleted. */
	actor: { username: string; displayName: string } | null;
	/** Null for member actions, which belong to no course. */
	course: { id: string; code: string } | null;
	/**
	 * Null for member actions. `isRemoved` and `isDeleted` are the post's state now, not when the
	 * action happened. A deleted post's title is empty.
	 */
	post: {
		id: string;
		kind: PostKind;
		title: string;
		isRemoved: boolean;
		isDeleted: boolean;
	} | null;
	/** Null for post actions, and when the member's account was deleted. */
	member: { username: string; displayName: string } | null;
	/** Set on removals only. */
	reason: RemovalReason | null;
	note: string | null;
	/** True on the newest removal of a post that is still removed. */
	canRestore: boolean;
	createdAt: string;
}

/** `still-removed` lists only the newest removal of each post that is still removed. */
export const MODERATION_LOG_FILTERS = ['all', 'still-removed'] as const;
export type ModerationLogFilter = (typeof MODERATION_LOG_FILTERS)[number];

export const moderationActionListQuerySchema = z.object({
	filter: z.enum(MODERATION_LOG_FILTERS).default('all'),
	/** The `nextCursor` of the previous page: a timestamp and an action id. */
	after: timestampIdCursorSchema.optional()
});
export type ModerationActionListQuery = z.output<typeof moderationActionListQuerySchema>;

export interface ModerationActionListResponse {
	/** Newest first. */
	actions: ModerationActionResponse[];
	/** Pass as `after` to load the next page; null on the last page. */
	nextCursor: string | null;
}

export const moderationEndpoints = {
	/** Removes the post with a reason. The course's moderators and administrators only. */
	removePost: ApiEndpoint.put('/api/posts/[postId]/removal').withJsonBody(removePostSchema),
	/** Restores a removed post. The course's moderators and administrators only. */
	restorePost: ApiEndpoint.delete('/api/posts/[postId]/removal'),
	/** One page of every course's and member's moderation actions. Administrators only. */
	listModerationActions: ApiEndpoint.get('/api/moderation-actions')
		.withQuery(moderationActionListQuerySchema)
		.returning<ModerationActionListResponse>(),
	/** One page of the actions in the caller's assigned courses. Course moderators only. */
	listAssignedCourseModerationActions: ApiEndpoint.get('/api/moderation-actions/assigned-courses')
		.withQuery(moderationActionListQuerySchema)
		.returning<ModerationActionListResponse>()
};

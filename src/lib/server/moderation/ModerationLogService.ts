import { ObjectId } from 'mongodb';
import type {
	ModerationActionListQuery,
	ModerationActionListResponse,
	ModerationActionResponse
} from '#lib/contracts/ModerationContract.ts';
import { AccessDeniedError, AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import { TimestampIdCursor } from '#lib/server/persistence/TimestampIdCursor.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import type { ModerationActionSummary } from './ModerationAction.ts';
import {
	moderationActionRepository,
	type ModerationActionRepository
} from './ModerationActionRepository.ts';
import {
	moderatorAssignmentRepository,
	type ModeratorAssignmentRepository
} from './ModeratorAssignmentRepository.ts';

/**
 * Shows who removed, restored, locked, suspended, or reinstated what, and why: every action to
 * administrators, and their own courses' actions to course moderators.
 */
export class ModerationLogService {
	private static readonly PAGE_SIZE = 50;

	constructor(
		private readonly actions: ModerationActionRepository,
		private readonly assignments: ModeratorAssignmentRepository
	) {}

	async listActions(
		query: ModerationActionListQuery,
		actor: ApplicationUser | null
	): Promise<ModerationActionListResponse> {
		AccessPolicy.requireAdministrator(actor);
		return this.findPage(query, null);
	}

	/** Only the courses assigned to the caller, so administrators use the full log instead. */
	async listAssignedCourseActions(
		query: ModerationActionListQuery,
		actor: ApplicationUser | null
	): Promise<ModerationActionListResponse> {
		const moderator = AccessPolicy.requireAdmittedUser(actor);
		const courseIds = await this.assignments.findCourseIdsOf(new ObjectId(moderator.id));
		if (courseIds.length === 0) {
			throw new AccessDeniedError('forbidden', 'Only course moderators can see this log.');
		}
		return this.findPage(query, courseIds);
	}

	/**
	 * The time of the removal a log row shows, which a Restore from that row must still match. Only
	 * removals in the actor's own log are found, so a refusal reveals nothing about other courses.
	 */
	async findRemovalTime(
		removalActionId: string,
		postId: string,
		actor: ApplicationUser
	): Promise<Date | null> {
		const courseIds =
			actor.role === 'administrator'
				? null
				: await this.assignments.findCourseIdsOf(new ObjectId(actor.id));
		return this.actions.findRemovalTime(
			new ObjectId(removalActionId),
			new ObjectId(postId),
			courseIds
		);
	}

	private async findPage(
		{ filter, after }: ModerationActionListQuery,
		courseIds: readonly ObjectId[] | null
	): Promise<ModerationActionListResponse> {
		const pageSize = ModerationLogService.PAGE_SIZE;
		const summaries = await this.actions.findSummaries({
			courseIds,
			isStillRemovedOnly: filter === 'still-removed',
			after: after ? TimestampIdCursor.parse(after) : null,
			limit: pageSize + 1
		});
		const page = summaries.slice(0, pageSize);
		const last = page.at(-1);
		return {
			actions: page.map(ModerationLogService.toResponse),
			nextCursor:
				last && summaries.length > pageSize
					? TimestampIdCursor.format(last.createdAt, last._id)
					: null
		};
	}

	private static toResponse(summary: ModerationActionSummary): ModerationActionResponse {
		const { post } = summary;
		return {
			id: summary._id.toHexString(),
			kind: summary.kind,
			actor: summary.actor,
			course: summary.course
				? { id: summary.course._id.toHexString(), code: summary.course.code }
				: null,
			post: post
				? {
						id: post._id.toHexString(),
						kind: post.kind,
						title: post.title,
						isRemoved: post.state === 'removed',
						isDeleted: post.state === 'deleted'
					}
				: null,
			member: summary.member,
			reason: summary.reason,
			note: summary.note,
			canRestore:
				summary.kind === 'post-removed' &&
				post?.state === 'removed' &&
				post.removedAt?.getTime() === summary.createdAt.getTime(),
			createdAt: summary.createdAt.toISOString()
		};
	}
}

export const moderationLogService = new ModerationLogService(
	moderationActionRepository,
	moderatorAssignmentRepository
);

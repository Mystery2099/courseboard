import type {
	ModerationActionListResponse,
	ModerationActionResponse
} from '#lib/contracts/ModerationContract.ts';
import { AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import type { ModerationActionSummary } from './ModerationAction.ts';
import {
	moderationActionRepository,
	type ModerationActionRepository
} from './ModerationActionRepository.ts';

/** Shows administrators who removed, restored, locked, suspended, or reinstated what, and why. */
export class ModerationLogService {
	private static readonly ACTION_LIMIT = 200;

	constructor(private readonly actions: ModerationActionRepository) {}

	async listActions(actor: ApplicationUser | null): Promise<ModerationActionListResponse> {
		AccessPolicy.requireAdministrator(actor);
		const limit = ModerationLogService.ACTION_LIMIT;
		const summaries = await this.actions.findSummaries(limit + 1);
		return {
			actions: summaries.slice(0, limit).map(ModerationLogService.toResponse),
			hasMoreActions: summaries.length > limit
		};
	}

	private static toResponse(summary: ModerationActionSummary): ModerationActionResponse {
		return {
			id: summary._id.toHexString(),
			kind: summary.kind,
			actor: summary.actor,
			course: summary.course
				? { id: summary.course._id.toHexString(), code: summary.course.code }
				: null,
			post: summary.post
				? {
						id: summary.post._id.toHexString(),
						kind: summary.post.kind,
						title: summary.post.title,
						isRemoved: summary.post.state === 'removed',
						isDeleted: summary.post.state === 'deleted'
					}
				: null,
			member: summary.member,
			reason: summary.reason,
			note: summary.note,
			createdAt: summary.createdAt.toISOString()
		};
	}
}

export const moderationLogService = new ModerationLogService(moderationActionRepository);

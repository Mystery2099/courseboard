import { ObjectId } from 'mongodb';
import { usernameSchema } from '#lib/contracts/UserProfileContract.ts';
import { AccessDeniedError, AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import {
	moderationActionRepository,
	type ModerationActionRepository
} from '#lib/server/moderation/ModerationActionRepository.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import {
	realtimeConnectionCloser,
	type RealtimeConnectionCloser
} from '#lib/server/realtime/RealtimeConnectionCloser.ts';
import type { ApplicationUser } from './ApplicationUser.ts';
import {
	applicationUserRepository,
	type ApplicationUserRepository
} from './ApplicationUserRepository.ts';

/**
 * Administrators suspend and reinstate members. A suspended account keeps its records but fails every
 * admission check, so its next request is refused, and its open sockets are closed. Administrators
 * can't be suspended. Each change is recorded in the moderation log.
 */
export class AccountSuspensionService {
	constructor(
		private readonly users: ApplicationUserRepository,
		private readonly moderationActions: ModerationActionRepository,
		private readonly connections: RealtimeConnectionCloser
	) {}

	/** Returns false when no onboarded member has that username. */
	async setSuspended(
		username: string,
		isSuspended: boolean,
		actor: ApplicationUser | null
	): Promise<boolean> {
		const administrator = AccessPolicy.requireAdministrator(actor);
		const parsedUsername = usernameSchema.safeParse(username);
		if (!parsedUsername.success) return false;
		const user = await this.users.findPublicProfileByUsername(parsedUsername.data);
		if (!user) return false;
		if (user.role === 'administrator') {
			throw new AccessDeniedError('forbidden', "Administrators can't be suspended.");
		}
		const status = isSuspended ? 'suspended' : 'active';
		const previousStatus = await mongoClientProvider.runInTransaction(async (session) => {
			const before = await this.users.setMemberStatus(user._id, status, session);
			if (before !== null && before !== status) {
				await this.moderationActions.insert(
					{
						_id: new ObjectId(),
						kind: isSuspended ? 'member-suspended' : 'member-reinstated',
						actorId: new ObjectId(administrator.id),
						courseId: null,
						postId: null,
						memberId: user._id,
						reason: null,
						note: null,
						createdAt: new Date()
					},
					session
				);
			}
			return before;
		});
		if (previousStatus === null) return false;
		if (isSuspended) this.connections.closeConnectionsOf(user._id.toHexString());
		return true;
	}
}

export const accountSuspensionService = new AccountSuspensionService(
	applicationUserRepository,
	moderationActionRepository,
	realtimeConnectionCloser
);

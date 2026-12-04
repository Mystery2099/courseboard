import { ObjectId } from 'mongodb';
import {
	invitationRepository,
	type InvitationRepository
} from '#lib/server/admission/InvitationRepository.ts';
import { AccessDeniedError, AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import {
	membershipRepository,
	type MembershipRepository
} from '#lib/server/catalog/MembershipRepository.ts';
import {
	reactionRepository,
	type ReactionRepository
} from '#lib/server/content/ReactionRepository.ts';
import {
	academicHistoryRepository,
	type AcademicHistoryRepository
} from '#lib/server/history/AcademicHistoryRepository.ts';
import { imageService, type ImageService } from '#lib/server/media/ImageService.ts';
import {
	mentionRepository,
	type MentionRepository
} from '#lib/server/mentions/MentionRepository.ts';
import {
	moderatorAssignmentRepository,
	type ModeratorAssignmentRepository
} from '#lib/server/moderation/ModeratorAssignmentRepository.ts';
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
import { clerkIdentityRemover, type ClerkIdentityRemover } from './ClerkIdentityRemover.ts';

/**
 * Deletes a member's own account. One transaction removes the profile, academic history and private
 * notes, followed courses, reactions, moderator assignments, mention links to the account, and the
 * invitation holding its email, and claims its unpublished uploads. Posts, replies, and reviews stay
 * and show "Deleted user"; published reviews keep counting in course statistics. The Clerk identity
 * is deleted last, and a sign-in that still finds it deletes it again.
 */
export class AccountDeletionService {
	constructor(
		private readonly users: ApplicationUserRepository,
		private readonly histories: AcademicHistoryRepository,
		private readonly memberships: MembershipRepository,
		private readonly reactions: ReactionRepository,
		private readonly moderatorAssignments: ModeratorAssignmentRepository,
		private readonly mentions: MentionRepository,
		private readonly invitations: InvitationRepository,
		private readonly images: ImageService,
		private readonly connections: RealtimeConnectionCloser,
		private readonly identities: ClerkIdentityRemover
	) {}

	/** Returns false when the account was already deleted, for example by a concurrent request. */
	async deleteOwnAccount(actor: ApplicationUser | null): Promise<boolean> {
		const user = AccessPolicy.requireAdmittedUser(actor);
		// Keeps the platform from losing its last administrator; another one can't demote them yet.
		if (user.role === 'administrator') {
			throw new AccessDeniedError('forbidden', "Administrators can't delete their account.");
		}
		const userId = new ObjectId(user.id);
		const isDeleted = await mongoClientProvider.runInTransaction(async (session) => {
			const deleted = await this.users.markDeleted(userId, new Date(), session);
			if (!deleted) return false;
			await this.histories.deleteAllOf(userId, session);
			await this.memberships.deleteAllOf(userId, session);
			await this.reactions.deleteAllOf(userId, session);
			await this.moderatorAssignments.deleteAllOf(userId, session);
			await this.mentions.removeMentionsOf(userId, session);
			await this.images.releaseUnattachedUploadsOf(userId, session);
			if (deleted.admittedByInvitationId) {
				await this.invitations.delete(deleted.admittedByInvitationId, session);
			}
			return true;
		});
		if (!isDeleted) return false;
		this.connections.closeConnectionsOf(user.id);
		void this.images
			.deleteReleasedUploadsOf(userId)
			.catch((cause: unknown) =>
				console.error("Couldn't delete a deleted account's uploads:", cause)
			);
		await this.finishDeletingIdentity(user.clerkUserId);
		return true;
	}

	/** A failure is logged; the next request signed in as that identity deletes it again. */
	private async finishDeletingIdentity(clerkUserId: string): Promise<void> {
		await this.identities
			.deleteIdentity(clerkUserId)
			.catch((cause: unknown) => console.error("Couldn't delete a Clerk identity:", cause));
	}
}

export const accountDeletionService = new AccountDeletionService(
	applicationUserRepository,
	academicHistoryRepository,
	membershipRepository,
	reactionRepository,
	moderatorAssignmentRepository,
	mentionRepository,
	invitationRepository,
	imageService,
	realtimeConnectionCloser,
	clerkIdentityRemover
);

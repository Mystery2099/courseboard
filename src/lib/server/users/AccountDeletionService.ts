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
 * invitations holding its email, and claims its unpublished uploads. Posts, replies, and reviews stay
 * and show "Deleted user"; published reviews keep counting in course statistics. The Clerk identity
 * is deleted as the transaction's last step, so a Clerk failure leaves everything in place to retry.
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
		let isDeleted: boolean;
		try {
			isDeleted = await this.deleteInTransaction(user, userId);
		} catch (cause) {
			// Clerk may have deleted the identity before the commit failed, or its reply was lost. The
			// member can no longer sign in to retry, so finish the MongoDB side now.
			if (await this.identities.exists(user.clerkUserId)) throw cause;
			isDeleted = await this.deleteInTransaction(user, userId);
		}
		if (!isDeleted) return false;
		this.connections.closeConnectionsOf(user.id);
		void this.images
			.deleteReleasedUploadsOf(userId)
			.catch((cause: unknown) =>
				console.error("Couldn't delete a deleted account's uploads:", cause)
			);
		return true;
	}

	private deleteInTransaction(user: ApplicationUser, userId: ObjectId): Promise<boolean> {
		return mongoClientProvider.runInTransaction(async (session) => {
			const deleted = await this.users.markDeleted(userId, new Date(), session);
			if (!deleted) return false;
			await this.histories.deleteAllOf(userId, session);
			await this.memberships.deleteAllOf(userId, session);
			await this.reactions.deleteAllOf(userId, session);
			await this.moderatorAssignments.deleteAllOf(userId, session);
			await this.mentions.removeMentionsOf(userId, session);
			await this.images.releaseUnattachedUploadsOf(userId, session);
			if (deleted.admittedByInvitationId) {
				await this.invitations.deleteAllForEmailOf(deleted.admittedByInvitationId, session);
			}
			// Throwing here aborts the transaction. A retried transaction finds the identity gone, which
			// counts as deleted.
			await this.identities.deleteIdentity(user.clerkUserId);
			return true;
		});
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

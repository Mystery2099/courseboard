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
import { fieldCipherProvider } from '#lib/server/security/FieldCipherProvider.ts';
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

const SWEEP_TIMER_KEY = Symbol.for('courseboard.accountDeletionSweep');
const HOUR_IN_MILLISECONDS = 60 * 60 * 1000;

/**
 * Deletes a member's own account. One transaction removes the profile, academic history and private
 * notes, followed courses, reactions, moderator assignments, mention links to the account, and the
 * invitations holding its email, and claims its unpublished uploads. Posts, replies, and reviews stay
 * and show "Deleted user"; published reviews keep counting in course statistics. The Clerk identity
 * is deleted as the transaction's last step, so a Clerk failure leaves everything in place to retry,
 * and an hourly sweep finishes any deletion that Clerk completed but MongoDB didn't.
 */
export class AccountDeletionService {
	/** Long enough that a deletion still running isn't mistaken for an interrupted one. */
	private static readonly INTERRUPTED_AFTER_MILLISECONDS = 10 * 60 * 1000;
	private static readonly SWEEP_BATCH_SIZE = 50;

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
		// Committed first, so the sweep can finish a deletion that Clerk completed and MongoDB didn't.
		await this.users.markDeletionRequested(userId, new Date());
		try {
			return await this.finishDeletion(userId, user.clerkUserId);
		} catch (cause) {
			// Clerk may have deleted the identity before the commit failed, or its reply was lost. The
			// member can no longer sign in to retry, so finish the MongoDB side now.
			if (await this.identities.exists(user.clerkUserId)) throw cause;
			return this.finishDeletion(userId, user.clerkUserId);
		}
	}

	/**
	 * Sweeps now and every hour after. The timer is kept per process, so a development reload
	 * replaces it instead of adding another.
	 */
	startSweeping(): void {
		const sweepTimers = globalThis as { [SWEEP_TIMER_KEY]?: ReturnType<typeof setInterval> };
		clearInterval(sweepTimers[SWEEP_TIMER_KEY]);
		const sweep = () =>
			void this.finishInterruptedDeletions().catch((cause: unknown) =>
				console.error("Couldn't sweep interrupted account deletions:", cause)
			);
		sweep();
		// Unreferenced, so the timer never keeps the process alive on its own.
		sweepTimers[SWEEP_TIMER_KEY] = setInterval(sweep, HOUR_IN_MILLISECONDS).unref();
	}

	/**
	 * Finishes deletions whose Clerk identity is gone. When the identity still exists, Clerk refused
	 * the deletion and the member can sign in to try again, so the request is cleared instead.
	 */
	async finishInterruptedDeletions(): Promise<void> {
		const requestedBefore = new Date(
			Date.now() - AccountDeletionService.INTERRUPTED_AFTER_MILLISECONDS
		);
		const unfinished = await this.users.findUnfinishedDeletions(
			requestedBefore,
			AccountDeletionService.SWEEP_BATCH_SIZE
		);
		for (const { _id: userId, clerkUserId } of unfinished) {
			try {
				if (await this.identities.exists(clerkUserId))
					await this.users.clearDeletionRequest(userId);
				else await this.finishDeletion(userId, clerkUserId);
			} catch (cause) {
				console.error("Couldn't finish an interrupted account deletion:", cause);
			}
		}
	}

	private async finishDeletion(userId: ObjectId, clerkUserId: string): Promise<boolean> {
		// The migration hashes old invitations; a transaction started earlier could miss those hashes.
		await fieldCipherProvider.getCipher();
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
				await this.invitations.deleteAllForEmailOf(deleted.admittedByInvitationId, session);
			}
			// Throwing here aborts the transaction. A retried transaction finds the identity gone, which
			// counts as deleted.
			await this.identities.deleteIdentity(clerkUserId);
			return true;
		});
		if (!isDeleted) return false;
		this.connections.closeConnectionsOf(userId.toHexString());
		void this.images
			.deleteReleasedUploadsOf(userId)
			.catch((cause: unknown) =>
				console.error("Couldn't delete a deleted account's uploads:", cause)
			);
		return true;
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

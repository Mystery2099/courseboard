import { ObjectId, type ClientSession, type Collection } from 'mongodb';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import type { FieldCipher } from '#lib/server/security/FieldCipher.ts';
import { fieldCipherProvider } from '#lib/server/security/FieldCipherProvider.ts';
import {
	INVITATIONS_COLLECTION_NAME,
	invitationEmailEncryptionContext,
	type InvitationDocument
} from './Invitation.ts';

type StoredInvitationSummary = Pick<
	InvitationDocument,
	'_id' | 'email' | 'createdAt' | 'expiresAt' | 'revokedAt' | 'redeemedAt'
>;

export type InvitationSummary = Omit<StoredInvitationSummary, 'email'> & { email: string };

/** A new invitation, with its email address in plaintext. */
export type NewInvitation = Omit<InvitationDocument, '_id' | 'email' | 'emailHash'> & {
	email: string;
};

/** Email addresses are passed in and returned as plaintext; the stored form never leaves here. */
export class InvitationRepository {
	private static readonly SUMMARY_PROJECTION = {
		email: 1,
		createdAt: 1,
		expiresAt: 1,
		revokedAt: 1,
		redeemedAt: 1
	} as const;

	private collection(): Collection<InvitationDocument> {
		return mongoClientProvider
			.getDatabase()
			.collection<InvitationDocument>(INVITATIONS_COLLECTION_NAME);
	}

	async ensureIndexes(): Promise<void> {
		await this.collection().createIndexes([
			{ key: { tokenHash: 1 }, unique: true },
			{ key: { createdAt: -1 } },
			{ key: { emailHash: 1 } }
		]);
	}

	/** Deletes every invitation to the email address of a deleted account's admitting invitation. */
	async deleteAllForEmailOf(invitationId: ObjectId, session: ClientSession): Promise<void> {
		const cipher = await fieldCipherProvider.getCipher();
		const admitting = await this.collection().findOne(
			{ _id: invitationId },
			{ projection: { email: 1, emailHash: 1 }, session }
		);
		if (!admitting) return;
		// A filter on a missing hash would match every invitation without one. Failing aborts the
		// deletion, so the member can try again once the migration has added the hash.
		if (!admitting.emailHash) throw new Error('The admitting invitation has no email hash yet.');
		const email = cipher.decrypt(admitting.email, invitationEmailEncryptionContext(invitationId));
		// An older release may still have written plaintext invitations to the same address.
		await this.collection().deleteMany(
			{ $or: [{ emailHash: admitting.emailHash }, { email }] },
			{ session }
		);
	}

	async insert(invitation: NewInvitation): Promise<void> {
		const invitationId = new ObjectId();
		const cipher = await fieldCipherProvider.getCipher();
		await this.collection().insertOne({
			...invitation,
			_id: invitationId,
			email: cipher.encrypt(invitation.email, invitationEmailEncryptionContext(invitationId)),
			emailHash: cipher.computeLookupHash(invitation.email)
		});
	}

	/**
	 * Every invitation that can still be redeemed, newest first. Pending invitations expire after
	 * seven days, so this set stays small; `limit` is a safety ceiling, not a page size.
	 */
	async findPending(now: Date, limit: number): Promise<InvitationSummary[]> {
		const cipher = await fieldCipherProvider.getCipher();
		const invitations = await this.collection()
			.find<StoredInvitationSummary>(
				{ redeemedAt: null, revokedAt: null, expiresAt: { $gt: now } },
				{ projection: InvitationRepository.SUMMARY_PROJECTION, sort: { createdAt: -1 }, limit }
			)
			.toArray();
		return invitations.map((invitation) => InvitationRepository.decryptEmail(invitation, cipher));
	}

	/** The most recent invitations that were redeemed, revoked, or have expired. */
	async findRecentClosed(now: Date, limit: number): Promise<InvitationSummary[]> {
		const cipher = await fieldCipherProvider.getCipher();
		const invitations = await this.collection()
			.find<StoredInvitationSummary>(
				{
					$or: [
						{ redeemedAt: { $ne: null } },
						{ revokedAt: { $ne: null } },
						{ expiresAt: { $lte: now } }
					]
				},
				{ projection: InvitationRepository.SUMMARY_PROJECTION, sort: { createdAt: -1 }, limit }
			)
			.toArray();
		return invitations.map((invitation) => InvitationRepository.decryptEmail(invitation, cipher));
	}

	async findByTokenHash(
		tokenHash: string,
		session?: ClientSession
	): Promise<Pick<InvitationDocument, '_id' | 'expiresAt' | 'revokedAt' | 'redeemedAt'> | null> {
		return this.collection().findOne(
			{ tokenHash },
			{ projection: { expiresAt: 1, revokedAt: 1, redeemedAt: 1 }, session }
		);
	}

	/**
	 * Atomically marks a pending invitation as redeemed when its email is one of `verifiedEmails`,
	 * which must already be normalized.
	 * Returns the claimed invitation, or null when nothing matched.
	 */
	async claim(
		tokenHash: string,
		verifiedEmails: string[],
		clerkUserId: string,
		now: Date,
		session: ClientSession
	): Promise<Pick<InvitationDocument, '_id'> | null> {
		const cipher = await fieldCipherProvider.getCipher();
		return this.collection().findOneAndUpdate(
			{
				tokenHash,
				emailHash: { $in: verifiedEmails.map((email) => cipher.computeLookupHash(email)) },
				redeemedAt: null,
				revokedAt: null,
				expiresAt: { $gt: now }
			},
			{ $set: { redeemedAt: now, redeemedByClerkUserId: clerkUserId } },
			{ projection: { _id: 1 }, session }
		);
	}

	/** Revokes the invitation if it is still unused; returns whether it was revoked. */
	async revoke(invitationId: ObjectId, now: Date): Promise<boolean> {
		const result = await this.collection().updateOne(
			{ _id: invitationId, redeemedAt: null, revokedAt: null },
			{ $set: { revokedAt: now } }
		);
		return result.modifiedCount === 1;
	}

	private static decryptEmail(
		invitation: StoredInvitationSummary,
		cipher: FieldCipher
	): InvitationSummary {
		const email = cipher.decrypt(
			invitation.email,
			invitationEmailEncryptionContext(invitation._id)
		);
		return { ...invitation, email };
	}
}

export const invitationRepository = new InvitationRepository();

import type { ObjectId } from 'mongodb';
import type { EncryptedField } from '#lib/server/security/FieldCipher.ts';

export const INVITATIONS_COLLECTION_NAME = 'invitations';

export const INVITATION_VALIDITY_MILLISECONDS = 7 * 24 * 60 * 60 * 1000;

/** Binds an encrypted email address to its invitation, so it can't be moved to another. */
export function invitationEmailEncryptionContext(invitationId: ObjectId): string {
	return `${INVITATIONS_COLLECTION_NAME}.email:${invitationId.toHexString()}`;
}

/**
 * A single-use application invitation. Only the SHA-256 hash of the link token is stored, so a
 * database read never reveals a usable link, and the email address is stored encrypted.
 */
export interface InvitationDocument {
	_id: ObjectId;
	/** Lowercased and trimmed, then encrypted; the repository returns it in plaintext. */
	email: EncryptedField;
	/**
	 * Keyed hash of the normalized email, matched against the redeemer's verified Clerk addresses.
	 * Missing only on an invitation stored before encryption that the startup migration hasn't reached.
	 */
	emailHash?: string;
	tokenHash: string;
	createdByUserId: ObjectId;
	createdAt: Date;
	expiresAt: Date;
	revokedAt: Date | null;
	redeemedAt: Date | null;
	redeemedByClerkUserId: string | null;
}

export type InvitationStatus = 'pending' | 'redeemed' | 'revoked' | 'expired';

export function determineInvitationStatus(
	invitation: Pick<InvitationDocument, 'expiresAt' | 'revokedAt' | 'redeemedAt'>,
	now: Date
): InvitationStatus {
	if (invitation.redeemedAt) return 'redeemed';
	if (invitation.revokedAt) return 'revoked';
	if (invitation.expiresAt.getTime() <= now.getTime()) return 'expired';
	return 'pending';
}

export function normalizeEmailAddress(emailAddress: string): string {
	return emailAddress.trim().toLowerCase();
}

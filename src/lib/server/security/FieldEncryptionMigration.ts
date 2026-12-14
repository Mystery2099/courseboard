import { Binary, MongoServerError, type Db, type ObjectId } from 'mongodb';
import {
	INVITATIONS_COLLECTION_NAME,
	invitationEmailEncryptionContext,
	normalizeEmailAddress
} from '#lib/server/admission/Invitation.ts';
import {
	ACADEMIC_HISTORIES_COLLECTION_NAME,
	privateNoteEncryptionContext
} from '#lib/server/history/AcademicHistoryEntry.ts';
import type { FieldCipher } from './FieldCipher.ts';

export const ENCRYPTION_KEY_CHECKS_COLLECTION_NAME = 'encryptionKeyChecks';

/** The configured key can't be proven to be the database's key; retrying won't help. */
export class FieldEncryptionKeyRefusedError extends Error {
	static wrongKey(): FieldEncryptionKeyRefusedError {
		return new FieldEncryptionKeyRefusedError(
			'FIELD_ENCRYPTION_KEY is not the key this database was encrypted with; nothing was changed.'
		);
	}

	static missingKeyCheck(): FieldEncryptionKeyRefusedError {
		return new FieldEncryptionKeyRefusedError(
			`The database holds encrypted values but no ${ENCRYPTION_KEY_CHECKS_COLLECTION_NAME} record, so its key can't be verified; restore that record from a backup. Nothing was changed.`
		);
	}

	private constructor(message: string) {
		super(message);
		this.name = 'FieldEncryptionKeyRefusedError';
	}
}
const KEY_CHECK_ID = 'fieldEncryption';
const KEY_CHECK_PLAINTEXT = 'courseboard field encryption key check';
const PLAINTEXT_EMAIL_INDEX_NAME = 'email_1';
const NAMESPACE_NOT_FOUND_CODE = 26;

/**
 * Makes a database safe to use with a key: refuses a key other than the one the database was first
 * encrypted with, then encrypts the notes and invitation emails still stored as plaintext (written
 * before encryption, or restored from an older backup). Safe to run on every start.
 */
export class FieldEncryptionMigration {
	constructor(
		private readonly database: Db,
		private readonly cipher: FieldCipher
	) {}

	async run(): Promise<void> {
		await this.verifyKey();
		await this.encryptPrivateNotes();
		await this.encryptInvitationEmails();
		await this.dropPlaintextEmailIndex();
	}

	/**
	 * The first key to reach a database records a check value; any other key fails to decrypt it. A
	 * database that already holds encrypted values but lost its check record is refused, since its
	 * key is unknown.
	 */
	private async verifyKey(): Promise<void> {
		const keyChecks = this.database.collection<{ _id: string; check: Binary | string }>(
			ENCRYPTION_KEY_CHECKS_COLLECTION_NAME
		);
		const isKeyCheckMissing = !(await keyChecks.findOne({ _id: KEY_CHECK_ID }));
		// Reading the check again covers another process recording it and encrypting in between.
		if (
			isKeyCheckMissing &&
			(await this.holdsEncryptedValues()) &&
			!(await keyChecks.findOne({ _id: KEY_CHECK_ID }))
		) {
			throw FieldEncryptionKeyRefusedError.missingKeyCheck();
		}
		const result = await keyChecks.updateOne(
			{ _id: KEY_CHECK_ID },
			{ $setOnInsert: { check: this.cipher.encrypt(KEY_CHECK_PLAINTEXT, KEY_CHECK_ID) } },
			{ upsert: true }
		);
		if (result.upsertedCount > 0) {
			console.log(
				'Recorded this FIELD_ENCRYPTION_KEY as the database key; others will be refused.'
			);
		}
		const keyCheck = await keyChecks.findOne({ _id: KEY_CHECK_ID });
		try {
			// A string would be returned as it is, so only binary proves the key.
			if (
				keyCheck?.check instanceof Binary &&
				this.cipher.decrypt(keyCheck.check, KEY_CHECK_ID) === KEY_CHECK_PLAINTEXT
			) {
				return;
			}
		} catch {
			// A different key fails authentication; reported below.
		}
		throw FieldEncryptionKeyRefusedError.wrongKey();
	}

	private async holdsEncryptedValues(): Promise<boolean> {
		const [note, invitation] = await Promise.all([
			this.database
				.collection(ACADEMIC_HISTORIES_COLLECTION_NAME)
				.findOne({ privateNote: { $type: 'binData' } }, { projection: { _id: 1 } }),
			this.database
				.collection(INVITATIONS_COLLECTION_NAME)
				.findOne({ email: { $type: 'binData' } }, { projection: { _id: 1 } })
		]);
		return note !== null || invitation !== null;
	}

	private async encryptPrivateNotes(): Promise<void> {
		const entries = this.database.collection<{ _id: ObjectId; privateNote: Binary | string }>(
			ACADEMIC_HISTORIES_COLLECTION_NAME
		);
		let encryptedCount = 0;
		// Read up front: a scan with concurrent deletions could skip documents.
		const plaintextEntries = await entries
			.find({ privateNote: { $type: 'string' } }, { projection: { privateNote: 1 } })
			.toArray();
		for (const entry of plaintextEntries) {
			// Matching the plaintext too leaves a note its owner just changed alone.
			const result = await entries.updateOne(
				{ _id: entry._id, privateNote: entry.privateNote },
				{
					$set: {
						privateNote: this.cipher.encrypt(
							entry.privateNote as string,
							privateNoteEncryptionContext(entry._id)
						)
					}
				}
			);
			encryptedCount += result.modifiedCount;
		}
		if (encryptedCount > 0) console.log(`Encrypted ${encryptedCount} private notes.`);
	}

	private async encryptInvitationEmails(): Promise<void> {
		const invitations = this.database.collection<{ _id: ObjectId; email: Binary | string }>(
			INVITATIONS_COLLECTION_NAME
		);
		let encryptedCount = 0;
		// Also repairs an encrypted invitation that lost its hash, such as one patched by hand.
		const unfinishedInvitations = await invitations
			.find(
				{ $or: [{ email: { $type: 'string' } }, { emailHash: { $exists: false } }] },
				{ projection: { email: 1 } }
			)
			.toArray();
		for (const invitation of unfinishedInvitations) {
			const context = invitationEmailEncryptionContext(invitation._id);
			const email =
				typeof invitation.email === 'string'
					? normalizeEmailAddress(invitation.email)
					: this.decryptForRepair(invitation.email, context, invitation._id);
			const result = await invitations.updateOne(
				{ _id: invitation._id, email: invitation.email },
				{
					$set: {
						email: this.cipher.encrypt(email, context),
						emailHash: this.cipher.computeLookupHash(email)
					}
				}
			);
			encryptedCount += result.modifiedCount;
		}
		if (encryptedCount > 0) {
			console.log(`Encrypted or hashed ${encryptedCount} invitation email addresses.`);
		}
	}

	/** Names the invitation whose email can't be decrypted, so it can be fixed by hand. */
	private decryptForRepair(email: Binary, context: string, invitationId: ObjectId): string {
		try {
			return this.cipher.decrypt(email, context);
		} catch (cause) {
			throw new Error(`Invitation ${invitationId.toHexString()} has an unreadable email.`, {
				cause
			});
		}
	}

	private async dropPlaintextEmailIndex(): Promise<void> {
		const invitations = this.database.collection(INVITATIONS_COLLECTION_NAME);
		const indexes = await invitations.indexes().catch((error: unknown) => {
			// A database without invitations has no indexes to drop.
			if (error instanceof MongoServerError && error.code === NAMESPACE_NOT_FOUND_CODE) return [];
			throw error;
		});
		const indexNames = indexes.map((index) => index.name);
		if (indexNames.includes(PLAINTEXT_EMAIL_INDEX_NAME)) {
			await invitations.dropIndex(PLAINTEXT_EMAIL_INDEX_NAME);
		}
	}
}

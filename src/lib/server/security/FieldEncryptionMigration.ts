import { MongoServerError, type Binary, type Db, type ObjectId } from 'mongodb';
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

/** The configured key isn't the one the database was first encrypted with; retrying won't help. */
export class FieldEncryptionKeyRefusedError extends Error {
	constructor() {
		super(
			'FIELD_ENCRYPTION_KEY is not the key this database was encrypted with; nothing was changed.'
		);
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

	/** The first key to reach a database records a check value; any other key fails to decrypt it. */
	private async verifyKey(): Promise<void> {
		const keyChecks = this.database.collection<{ _id: string; check: Binary }>(
			ENCRYPTION_KEY_CHECKS_COLLECTION_NAME
		);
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
			if (keyCheck && this.cipher.decrypt(keyCheck.check, KEY_CHECK_ID) === KEY_CHECK_PLAINTEXT) {
				return;
			}
		} catch {
			// A different key fails authentication; reported below.
		}
		throw new FieldEncryptionKeyRefusedError();
	}

	private async encryptPrivateNotes(): Promise<void> {
		const entries = this.database.collection<{ _id: ObjectId; privateNote: Binary | string }>(
			ACADEMIC_HISTORIES_COLLECTION_NAME
		);
		let encryptedCount = 0;
		for await (const entry of entries.find(
			{ privateNote: { $type: 'string' } },
			{ projection: { privateNote: 1 } }
		)) {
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
		for await (const invitation of invitations.find(
			{ email: { $type: 'string' } },
			{ projection: { email: 1 } }
		)) {
			const email = normalizeEmailAddress(invitation.email as string);
			const result = await invitations.updateOne(
				{ _id: invitation._id, email: invitation.email },
				{
					$set: {
						email: this.cipher.encrypt(email, invitationEmailEncryptionContext(invitation._id)),
						emailHash: this.cipher.computeLookupHash(email)
					}
				}
			);
			encryptedCount += result.modifiedCount;
		}
		if (encryptedCount > 0) console.log(`Encrypted ${encryptedCount} invitation email addresses.`);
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

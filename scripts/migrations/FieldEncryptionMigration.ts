/**
 * Encrypts the private notes and invitation email addresses stored before field encryption, adds
 * each invitation's email lookup hash, and drops the old plaintext email index. Run it once, right
 * after the release with field encryption is deployed (invitations stored earlier can't be redeemed
 * until it has run), from the project root:
 *
 *   pnpm db:migrate:encrypt-fields
 *
 * It reads MONGODB_URI, MONGODB_DATABASE_NAME, and FIELD_ENCRYPTION_KEY from the environment or
 * `.env`; the key must be the one the deployed app uses. Values already encrypted are skipped, so
 * it is safe to repeat.
 */
import { MongoClient, type Db, type ObjectId } from 'mongodb';
import {
	INVITATIONS_COLLECTION_NAME,
	invitationEmailEncryptionContext,
	normalizeEmailAddress
} from '#lib/server/admission/Invitation.ts';
import {
	ACADEMIC_HISTORIES_COLLECTION_NAME,
	privateNoteEncryptionContext
} from '#lib/server/history/AcademicHistoryEntry.ts';
import { FieldCipher } from '#lib/server/security/FieldCipher.ts';

const PLAINTEXT_EMAIL_INDEX_NAME = 'email_1';
const ENCRYPTED_VALUE_PATTERN = new RegExp(`^${FieldCipher.CIPHERTEXT_PREFIX}`);

class FieldEncryptionMigration {
	constructor(
		private readonly database: Db,
		private readonly cipher: FieldCipher
	) {}

	async run(): Promise<void> {
		await this.encryptPrivateNotes();
		await this.encryptInvitationEmails();
		await this.dropPlaintextEmailIndex();
	}

	private async encryptPrivateNotes(): Promise<void> {
		const entries = this.database.collection<{ _id: ObjectId; privateNote: string }>(
			ACADEMIC_HISTORIES_COLLECTION_NAME
		);
		let encryptedCount = 0;
		for await (const entry of entries.find(
			{ privateNote: { $type: 'string', $not: ENCRYPTED_VALUE_PATTERN } },
			{ projection: { privateNote: 1 } }
		)) {
			// Matching the plaintext too leaves a note its owner just changed for the next run.
			const result = await entries.updateOne(
				{ _id: entry._id, privateNote: entry.privateNote },
				{
					$set: {
						privateNote: this.cipher.encrypt(
							entry.privateNote,
							privateNoteEncryptionContext(entry._id)
						)
					}
				}
			);
			encryptedCount += result.modifiedCount;
		}
		console.log(`${ACADEMIC_HISTORIES_COLLECTION_NAME}: encrypted ${encryptedCount} notes`);
	}

	private async encryptInvitationEmails(): Promise<void> {
		const invitations = this.database.collection<{ _id: ObjectId; email: string }>(
			INVITATIONS_COLLECTION_NAME
		);
		let encryptedCount = 0;
		for await (const invitation of invitations.find(
			{ email: { $type: 'string', $not: ENCRYPTED_VALUE_PATTERN } },
			{ projection: { email: 1 } }
		)) {
			const email = normalizeEmailAddress(invitation.email);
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
		console.log(`${INVITATIONS_COLLECTION_NAME}: encrypted ${encryptedCount} email addresses`);
	}

	private async dropPlaintextEmailIndex(): Promise<void> {
		const invitations = this.database.collection(INVITATIONS_COLLECTION_NAME);
		const indexNames = (await invitations.indexes()).map((index) => index.name);
		if (!indexNames.includes(PLAINTEXT_EMAIL_INDEX_NAME)) return;
		await invitations.dropIndex(PLAINTEXT_EMAIL_INDEX_NAME);
		console.log(`${INVITATIONS_COLLECTION_NAME}: dropped ${PLAINTEXT_EMAIL_INDEX_NAME}`);
	}
}

const uri = process.env.MONGODB_URI;
const databaseName = process.env.MONGODB_DATABASE_NAME;
const encryptionKey = process.env.FIELD_ENCRYPTION_KEY;
if (!uri || !databaseName || !encryptionKey) {
	console.error('Set MONGODB_URI, MONGODB_DATABASE_NAME, and FIELD_ENCRYPTION_KEY.');
	process.exit(1);
}
const cipher = new FieldCipher(Buffer.from(encryptionKey, 'base64'));
const client = new MongoClient(uri);
try {
	await new FieldEncryptionMigration(client.db(databaseName), cipher).run();
} finally {
	await client.close();
}

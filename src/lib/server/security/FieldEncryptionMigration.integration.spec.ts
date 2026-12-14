import { randomBytes } from 'node:crypto';
import { Binary, MongoClient, ObjectId } from 'mongodb';
import { expect, it } from 'vitest';
import { invitationEmailEncryptionContext } from '#lib/server/admission/Invitation.ts';
import { privateNoteEncryptionContext } from '#lib/server/history/AcademicHistoryEntry.ts';
import { FieldCipher } from './FieldCipher.ts';
import { FieldEncryptionMigration } from './FieldEncryptionMigration.ts';

const testMongoDbUri = process.env.TEST_MONGODB_URI;

/** Opt in against a throwaway local replica set, never the application's configured database. */
it.skipIf(!testMongoDbUri)(
	'encrypts plaintext once and refuses a key the database was not encrypted with',
	async () => {
		if (!testMongoDbUri || !/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(testMongoDbUri)) {
			throw new Error('TEST_MONGODB_URI must point to a local 127.0.0.1 port.');
		}
		const client = new MongoClient(testMongoDbUri);
		const database = client.db(`field_encryption_${new ObjectId().toHexString()}`);
		const cipher = new FieldCipher(randomBytes(FieldCipher.MASTER_KEY_BYTES));
		const entryId = new ObjectId();
		const invitationId = new ObjectId();
		try {
			// A note that looks like the old ciphertext prefix is still just a note.
			await database
				.collection('academicHistories')
				.insertOne({ _id: entryId, privateNote: 'enc:v1: study group notes' });
			await database
				.collection('invitations')
				.insertOne({ _id: invitationId, email: 'Sam@Example.edu' });
			await database.collection('invitations').createIndex({ email: 1 });

			const wrongKeyMigration = new FieldEncryptionMigration(
				database,
				new FieldCipher(randomBytes(FieldCipher.MASTER_KEY_BYTES))
			);
			await new FieldEncryptionMigration(database, cipher).run();
			const note = await database.collection('academicHistories').findOne({ _id: entryId });
			const invitation = await database.collection('invitations').findOne({ _id: invitationId });
			// Encrypted, but its hash was lost, as after a hand-patched restore.
			const unhashedInvitationId = new ObjectId();
			await database.collection('invitations').insertOne({
				_id: unhashedInvitationId,
				email: cipher.encrypt(
					'ana@example.edu',
					invitationEmailEncryptionContext(unhashedInvitationId)
				)
			});
			await new FieldEncryptionMigration(database, cipher).run();
			const lateEntryId = new ObjectId();
			await database
				.collection('academicHistories')
				.insertOne({ _id: lateEntryId, privateNote: 'written by an older release' });
			await expect(wrongKeyMigration.run()).rejects.toThrow('not the key');
			expect(
				await database.collection('academicHistories').findOne({ _id: lateEntryId })
			).toMatchObject({ privateNote: 'written by an older release' });
			await database.collection('academicHistories').deleteOne({ _id: lateEntryId });
			// Encrypted values without a key check have an unknown key, so even the right key is refused.
			await database.collection('encryptionKeyChecks').deleteMany({});
			await expect(new FieldEncryptionMigration(database, cipher).run()).rejects.toThrow(
				"key can't be verified"
			);

			expect(note?.privateNote).toBeInstanceOf(Binary);
			expect(cipher.decrypt(note?.privateNote, privateNoteEncryptionContext(entryId))).toBe(
				'enc:v1: study group notes'
			);
			expect(
				cipher.decrypt(invitation?.email, invitationEmailEncryptionContext(invitationId))
			).toBe('sam@example.edu');
			expect(invitation?.emailHash).toBe(cipher.computeLookupHash('sam@example.edu'));
			expect(
				await database.collection('invitations').findOne({ _id: unhashedInvitationId })
			).toMatchObject({ emailHash: cipher.computeLookupHash('ana@example.edu') });
			// The second run and the refused key left both values as they were.
			expect(await database.collection('academicHistories').findOne({ _id: entryId })).toEqual(
				note
			);
			expect(await database.collection('invitations').findOne({ _id: invitationId })).toEqual(
				invitation
			);
			expect(
				(await database.collection('invitations').indexes()).map((index) => index.name)
			).toEqual(['_id_']);
		} finally {
			await database.dropDatabase();
			await client.close();
		}
	}
);

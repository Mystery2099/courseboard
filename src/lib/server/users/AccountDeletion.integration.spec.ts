import { randomBytes } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { MongoClient, ObjectId } from 'mongodb';
import {
	createPostSchema,
	createReplySchema,
	postListQuerySchema
} from '#lib/contracts/PostContract.ts';
import { clerkClient } from 'svelte-clerk/server';
import { AccessDeniedError } from '#lib/server/access/AccessPolicy.ts';
import { postService } from '#lib/server/content/PostService.ts';
import { replyService } from '#lib/server/content/ReplyService.ts';
import { reviewService } from '#lib/server/content/ReviewService.ts';
import { imageService } from '#lib/server/media/ImageService.ts';
import { moderationLogService } from '#lib/server/moderation/ModerationLogService.ts';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { invitationEmailEncryptionContext } from '#lib/server/admission/Invitation.ts';
import { FieldCipher } from '#lib/server/security/FieldCipher.ts';
import { fieldCipherProvider } from '#lib/server/security/FieldCipherProvider.ts';
import { accountDeletionService } from './AccountDeletionService.ts';
import { accountSuspensionService } from './AccountSuspensionService.ts';
import type { ApplicationUser } from './ApplicationUser.ts';

vi.mock('svelte-clerk/server', () => ({
	clerkClient: { users: { deleteUser: vi.fn(), getUser: vi.fn() } }
}));

const testMongoDbUri = process.env.TEST_MONGODB_URI;

function createUser(username: string, role: ApplicationUser['role']): ApplicationUser {
	return {
		id: new ObjectId().toHexString(),
		clerkUserId: `user_${username}`,
		role,
		status: 'active',
		profile: {
			username,
			displayName: username,
			primaryInstitutionId: new ObjectId().toHexString(),
			isPrimaryInstitutionHidden: false,
			showsMediaLinks: false
		}
	};
}

/** Opt in against a throwaway local replica set, never the application's configured database. */
it.skipIf(!testMongoDbUri)(
	'deletes an account’s private data and keeps its content as Deleted user',
	async () => {
		if (!testMongoDbUri || !/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(testMongoDbUri)) {
			throw new Error('TEST_MONGODB_URI must point to a local 127.0.0.1 port.');
		}
		const client = new MongoClient(testMongoDbUri);
		const database = client.db(`account_deletion_${new ObjectId().toHexString()}`);
		vi.spyOn(mongoClientProvider, 'getDatabase').mockReturnValue(database);
		vi.spyOn(mongoClientProvider, 'startSession').mockImplementation(() => client.startSession());
		// Claimed uploads are checked in MongoDB; their bytes are never sent to a real bucket.
		vi.spyOn(imageService, 'deleteReleasedUploadsOf').mockResolvedValue();
		try {
			await client.connect();
			await DatabaseIndexInitializer.ensureIndexes();
			const administrator = createUser('platform_admin', 'administrator');
			const author = createUser('sam_r', 'member');
			const reader = createUser('ana_l', 'member');
			const authorId = new ObjectId(author.id);
			const course = { courseId: new ObjectId() };
			const courseIdText = course.courseId.toHexString();
			const invitationId = new ObjectId();
			const now = new Date();
			await database.collection('courses').insertOne({
				_id: course.courseId,
				code: 'CISY 8503',
				institutionId: new ObjectId()
			});
			await database.collection('users').insertMany(
				[administrator, author, reader].map((user) => ({
					_id: new ObjectId(user.id),
					clerkUserId: user.clerkUserId,
					role: user.role,
					status: 'active',
					admittedByInvitationId: user === author ? invitationId : null,
					admittedAt: now,
					username: user.profile?.username,
					displayName: user.profile?.displayName,
					primaryInstitutionId: new ObjectId(user.profile?.primaryInstitutionId),
					onboardedAt: now,
					lastVisitedCourseId: course.courseId
				}))
			);
			const cipher = new FieldCipher(randomBytes(FieldCipher.MASTER_KEY_BYTES));
			vi.spyOn(fieldCipherProvider, 'getCipher').mockResolvedValue(cipher);
			const invitation = (email: string, tokenCharacter: string, _id = new ObjectId()) => ({
				_id,
				email: cipher.encrypt(email, invitationEmailEncryptionContext(_id)),
				emailHash: cipher.computeLookupHash(email),
				tokenHash: tokenCharacter.repeat(64),
				createdByUserId: new ObjectId(administrator.id),
				createdAt: now,
				expiresAt: now,
				revokedAt: null,
				redeemedAt: null,
				redeemedByClerkUserId: null
			});
			const legacyInvitation = invitation('ana@example.edu', 'c');
			delete (legacyInvitation as { emailHash?: string }).emailHash;
			await database.collection('invitations').insertMany([
				{
					...invitation('sam@example.edu', 'a', invitationId),
					redeemedAt: now,
					redeemedByClerkUserId: author.clerkUserId
				},
				invitation('sam@example.edu', 'b'),
				// Written by the release before encryption: no hash, and the address in plaintext.
				{
					...legacyInvitation,
					_id: new ObjectId(),
					tokenHash: 'd'.repeat(64),
					email: 'sam@example.edu'
				},
				// Another address, stored before encryption, is kept.
				{ ...legacyInvitation, email: 'ana@example.edu' }
			]);
			const question = await postService.createPost(
				courseIdText,
				createPostSchema.parse({
					kind: 'question',
					title: 'Where is lab 3?',
					bodyMarkdown: 'Ask @ana_l.'
				}),
				author
			);
			const mentioning = await postService.createPost(
				courseIdText,
				createPostSchema.parse({
					kind: 'discussion',
					title: 'Study group',
					bodyMarkdown: 'Join us, @sam_r.'
				}),
				reader
			);
			if (question.kind !== 'created' || mentioning.kind !== 'created') {
				throw new Error('The posts were not created.');
			}
			const questionId = question.post.id;
			await replyService.createReply(
				questionId,
				createReplySchema.parse({ bodyMarkdown: 'Room 204.', submissionId: crypto.randomUUID() }),
				author
			);
			await database.collection('posts').insertOne({
				_id: new ObjectId(),
				...course,
				kind: 'review',
				authorId,
				title: 'Fair but fast',
				bodyMarkdown: 'Start the labs early.',
				reviewData: {
					status: 'took',
					term: { season: 'fall', year: 2026 },
					workload: 4,
					wouldTakeAgain: true
				},
				replyCount: 0,
				acceptedReplyId: null,
				lockedAt: null,
				state: 'published',
				createdAt: now,
				lastActivityAt: now
			});
			const ownedByAuthor = { userId: authorId };
			await database.collection('academicHistories').insertOne({
				...ownedByAuthor,
				courseId: course.courseId,
				status: 'took',
				term: { season: 'fall', year: 2026 },
				visibility: 'private',
				privateNote: 'Got a B.',
				createdAt: now,
				updatedAt: now
			});
			await database
				.collection('memberships')
				.insertOne({ ...ownedByAuthor, ...course, followedAt: now });
			await database.collection('reactions').insertOne({
				...ownedByAuthor,
				postId: new ObjectId(mentioning.post.id),
				replyId: null,
				emoji: 'thumbs-up',
				createdAt: now
			});
			await database.collection('moderatorAssignments').insertOne({
				...ownedByAuthor,
				...course,
				assignedBy: new ObjectId(administrator.id),
				assignedAt: now
			});
			const uploadId = new ObjectId();
			const uploadingId = new ObjectId();
			await database.collection('images').insertMany(
				[
					{ _id: uploadId, state: 'pending' },
					{ _id: uploadingId, state: 'uploading' }
				].map((image) => ({
					...image,
					uploaderId: authorId,
					postId: null,
					objectKey: `images/${image._id.toHexString()}`,
					byteSize: 1000,
					width: 10,
					height: 10,
					createdAt: now
				}))
			);
			expect(await accountSuspensionService.setSuspended('sam_r', true, administrator)).toBe(true);
			expect(await accountSuspensionService.setSuspended('sam_r', false, administrator)).toBe(true);

			await expect(accountDeletionService.deleteOwnAccount(administrator)).rejects.toBeInstanceOf(
				AccessDeniedError
			);
			// A Clerk failure aborts the whole deletion, so the member can try again.
			vi.mocked(clerkClient.users.deleteUser).mockRejectedValueOnce(new Error('Clerk is down.'));
			await expect(accountDeletionService.deleteOwnAccount(author)).rejects.toThrow(
				'Clerk is down.'
			);
			expect(await database.collection('users').findOne({ _id: authorId })).toMatchObject({
				status: 'active',
				username: 'sam_r'
			});
			expect(await database.collection('academicHistories').countDocuments(ownedByAuthor)).toBe(1);

			// When Clerk deleted the identity but its reply was lost, MongoDB is cleaned up anyway.
			vi.mocked(clerkClient.users.deleteUser).mockRejectedValueOnce(new Error('Socket hang up.'));
			vi.mocked(clerkClient.users.getUser).mockRejectedValueOnce({ status: 404 });
			expect(await accountDeletionService.deleteOwnAccount(author)).toBe(true);
			expect(clerkClient.users.deleteUser).toHaveBeenCalledWith(author.clerkUserId);

			// The record keeps only what retained content and a later sign-in need.
			const stored = await database.collection('users').findOne({ _id: authorId });
			expect(Object.keys(stored ?? {}).sort()).toEqual(
				[
					'_id',
					'admittedAt',
					'admittedByInvitationId',
					'clerkUserId',
					'deletedAt',
					'role',
					'status'
				].sort()
			);
			expect(stored).toMatchObject({ status: 'deleted', admittedByInvitationId: null });
			for (const name of [
				'academicHistories',
				'memberships',
				'reactions',
				'moderatorAssignments'
			]) {
				expect(await database.collection(name).countDocuments(ownedByAuthor)).toBe(0);
			}
			const invitations = await database.collection('invitations').find().toArray();
			expect(invitations.map(({ email }) => email)).toEqual(['ana@example.edu']);
			expect(await database.collection('images').findOne({ _id: uploadId })).toMatchObject({
				state: 'deleting'
			});
			// An upload still in progress is left for the day-old sweep.
			expect(await database.collection('images').findOne({ _id: uploadingId })).toMatchObject({
				state: 'uploading'
			});

			// Content stays, shown as Deleted user, and the review still counts.
			const posts =
				(await postService.listPosts(courseIdText, postListQuerySchema.parse({}), reader))?.posts ??
				[];
			expect(posts.find((post) => post.id === questionId)?.author).toBeNull();
			expect((await postService.getPost(questionId, reader))?.bodyMarkdown).toBe('Ask @ana_l.');
			expect((await replyService.listReplies(questionId, {}, reader))?.replies).toMatchObject([
				{ author: null, bodyMarkdown: 'Room 204.' }
			]);
			expect((await reviewService.getCourseContext(courseIdText, reader))?.statistics).toEqual({
				reviewCount: 1,
				averageWorkload: 4,
				wouldTakeAgainPercentage: 100
			});
			// A mention of the deleted account stays as text but no longer links to it.
			expect(await postService.getPost(mentioning.post.id, reader)).toMatchObject({
				bodyMarkdown: 'Join us, @sam_r.',
				mentionedUsernames: []
			});
			const log = (await moderationLogService.listActions({ filter: 'all' }, administrator))
				.actions;
			expect(log.map((action) => action.member)).toEqual([null, null]);

			// The sweep clears a request whose identity still exists and finishes one whose identity is gone.
			const readerId = new ObjectId(reader.id);
			const longAgo = new Date(Date.now() - 60 * 60 * 1000);
			await database
				.collection('users')
				.updateOne({ _id: readerId }, { $set: { deletionRequestedAt: longAgo } });
			await accountDeletionService.finishInterruptedDeletions();
			expect(await database.collection('users').findOne({ _id: readerId })).not.toHaveProperty(
				'deletionRequestedAt'
			);
			await database
				.collection('users')
				.updateOne({ _id: readerId }, { $set: { deletionRequestedAt: longAgo } });
			vi.mocked(clerkClient.users.getUser).mockRejectedValueOnce({ status: 404 });
			await accountDeletionService.finishInterruptedDeletions();
			expect(await database.collection('users').findOne({ _id: readerId })).toMatchObject({
				status: 'deleted'
			});

			// A second request finds nothing, and the deleted account can't be suspended.
			expect(await accountDeletionService.deleteOwnAccount(author)).toBe(false);
			expect(await accountSuspensionService.setSuspended('sam_r', true, administrator)).toBe(false);
			expect(await database.collection('users').findOne({ _id: authorId })).toMatchObject({
				status: 'deleted'
			});
		} finally {
			await database.dropDatabase();
			await client.close();
			vi.restoreAllMocks();
		}
	},
	30_000
);

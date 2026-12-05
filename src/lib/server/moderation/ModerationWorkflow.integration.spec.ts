import { expect, it, vi } from 'vitest';
import { MongoClient, ObjectId } from 'mongodb';
import { removePostSchema } from '#lib/contracts/ModerationContract.ts';
import { createPostSchema } from '#lib/contracts/PostContract.ts';
import { postService } from '#lib/server/content/PostService.ts';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { accountSuspensionService } from '#lib/server/users/AccountSuspensionService.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { moderationLogService } from './ModerationLogService.ts';

const testMongoDbUri = process.env.TEST_MONGODB_URI;

function createUser(username: string, role: ApplicationUser['role']): ApplicationUser {
	return {
		id: new ObjectId().toHexString(),
		clerkUserId: username,
		role,
		status: 'active',
		profile: {
			username,
			displayName: username,
			primaryInstitutionId: new ObjectId().toHexString(),
			isPrimaryInstitutionHidden: false
		}
	};
}

/** Opt in against a throwaway local replica set, never the application's configured database. */
it.skipIf(!testMongoDbUri)(
	'logs removals, restorations, and suspensions with the change they record in MongoDB',
	async () => {
		if (!testMongoDbUri || !/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(testMongoDbUri)) {
			throw new Error('TEST_MONGODB_URI must point to a local 127.0.0.1 port.');
		}
		const client = new MongoClient(testMongoDbUri);
		const database = client.db(`moderation_verification_${new ObjectId().toHexString()}`);
		vi.spyOn(mongoClientProvider, 'getDatabase').mockReturnValue(database);
		vi.spyOn(mongoClientProvider, 'startSession').mockImplementation(() => client.startSession());
		try {
			await client.connect();
			await DatabaseIndexInitializer.ensureIndexes();
			const administrator = createUser('platform_admin', 'administrator');
			const member = createUser('sam_r', 'member');
			const courseId = new ObjectId();
			await database.collection('courses').insertOne({
				_id: courseId,
				code: 'CISY 8503',
				spaceId: new ObjectId(),
				institutionId: new ObjectId()
			});
			await database.collection('users').insertMany(
				[administrator, member].map((user) => ({
					_id: new ObjectId(user.id),
					clerkUserId: user.clerkUserId,
					role: user.role,
					status: 'active',
					username: user.profile?.username,
					displayName: user.profile?.displayName
				}))
			);
			const created = await postService.createPost(
				courseId.toHexString(),
				createPostSchema.parse({
					kind: 'question',
					title: 'Midterm 2 answers',
					bodyMarkdown: 'Copy these.'
				}),
				member
			);
			if (created.kind !== 'created') throw new Error('The post was not created.');
			const postId = created.post.id;
			const removal = { reason: 'exam-answers', note: 'Second strike.' };

			expect(
				await postService.removePost(postId, removePostSchema.parse(removal), administrator)
			).toBe(true);
			// A second removal finds no visible post and logs nothing.
			expect(
				await postService.removePost(postId, removePostSchema.parse(removal), administrator)
			).toBe(false);
			expect(await postService.getPost(postId, member)).toBeNull();
			expect(await postService.restorePost(postId, administrator)).toBe(true);
			expect(await postService.restorePost(postId, administrator)).toBe(false);
			expect((await postService.getPost(postId, member))?.title).toBe('Midterm 2 answers');
			const restoredPost = await database
				.collection('posts')
				.findOne({ _id: new ObjectId(postId) });
			expect(restoredPost).toMatchObject({ state: 'published' });
			expect(restoredPost).not.toHaveProperty('removedAt');

			expect(await accountSuspensionService.setSuspended('sam_r', true, administrator)).toBe(true);
			expect(await accountSuspensionService.setSuspended('sam_r', true, administrator)).toBe(true);

			const log = await moderationLogService.listActions(administrator);
			expect(log.hasMoreActions).toBe(false);
			expect(log.actions.map((action) => action.kind)).toEqual([
				'member-suspended',
				'post-restored',
				'post-removed'
			]);
			expect(log.actions[2]).toMatchObject({
				actor: { username: 'platform_admin' },
				course: { id: courseId.toHexString(), code: 'CISY 8503' },
				post: { id: postId, kind: 'question', title: 'Midterm 2 answers', isRemoved: false },
				member: null,
				reason: 'exam-answers',
				note: 'Second strike.'
			});
			expect(log.actions[0]).toMatchObject({
				member: { username: 'sam_r' },
				course: null,
				post: null
			});
			await expect(moderationLogService.listActions(member)).rejects.toThrow();
		} finally {
			await database.dropDatabase();
			await client.close();
			vi.restoreAllMocks();
		}
	},
	30_000
);

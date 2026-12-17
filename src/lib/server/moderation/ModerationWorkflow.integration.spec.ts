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
			isPrimaryInstitutionHidden: false,
			showsMediaLinks: false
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

			const log = await moderationLogService.listActions({ filter: 'all' }, administrator);
			expect(log.nextCursor).toBeNull();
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
			await expect(moderationLogService.listActions({ filter: 'all' }, member)).rejects.toThrow();
		} finally {
			await database.dropDatabase();
			await client.close();
			vi.restoreAllMocks();
		}
	},
	30_000
);

it.skipIf(!testMongoDbUri)(
	"pages the log, lists posts still removed, and limits a course moderator's log to their courses",
	async () => {
		if (!testMongoDbUri || !/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(testMongoDbUri)) {
			throw new Error('TEST_MONGODB_URI must point to a local 127.0.0.1 port.');
		}
		const client = new MongoClient(testMongoDbUri);
		const database = client.db(`moderation_log_verification_${new ObjectId().toHexString()}`);
		vi.spyOn(mongoClientProvider, 'getDatabase').mockReturnValue(database);
		vi.spyOn(mongoClientProvider, 'startSession').mockImplementation(() => client.startSession());
		try {
			await client.connect();
			await DatabaseIndexInitializer.ensureIndexes();
			const administrator = createUser('platform_admin', 'administrator');
			const moderator = createUser('course_mod', 'member');
			const member = createUser('sam_r', 'member');
			const moderatedCourseId = new ObjectId();
			const otherCourseId = new ObjectId();
			await database.collection('courses').insertMany([
				{ _id: moderatedCourseId, code: 'CISY 8503', institutionId: new ObjectId() },
				{ _id: otherCourseId, code: 'MATH 1013', institutionId: new ObjectId() }
			]);
			await database.collection('users').insertMany(
				[administrator, moderator, member].map((user) => ({
					_id: new ObjectId(user.id),
					clerkUserId: user.clerkUserId,
					role: user.role,
					status: 'active',
					username: user.profile?.username,
					displayName: user.profile?.displayName
				}))
			);
			await database.collection('moderatorAssignments').insertOne({
				courseId: moderatedCourseId,
				userId: new ObjectId(moderator.id),
				assignedBy: new ObjectId(administrator.id),
				assignedAt: new Date()
			});
			const createQuestion = async (courseId: ObjectId, title: string) => {
				const created = await postService.createPost(
					courseId.toHexString(),
					createPostSchema.parse({ kind: 'question', title, bodyMarkdown: 'Body.' }),
					member
				);
				if (created.kind !== 'created') throw new Error('The post was not created.');
				return created.post.id;
			};
			const spam = removePostSchema.parse({ reason: 'spam' });
			const moderatedPostId = await createQuestion(moderatedCourseId, 'Moderated');
			const reRemovedPostId = await createQuestion(moderatedCourseId, 'Removed twice');
			const otherPostId = await createQuestion(otherCourseId, 'Elsewhere');

			expect(await postService.removePost(moderatedPostId, spam, moderator)).toBe(true);
			await expect(postService.removePost(otherPostId, spam, moderator)).rejects.toThrow();
			expect(await postService.removePost(otherPostId, spam, administrator)).toBe(true);
			expect(await postService.removePost(reRemovedPostId, spam, administrator)).toBe(true);
			expect(await postService.restorePost(reRemovedPostId, moderator)).toBe(true);
			expect(await postService.removePost(reRemovedPostId, spam, moderator)).toBe(true);

			// The moderator sees only their course, with Restore on the newest removal of each post.
			const courseLog = await moderationLogService.listAssignedCourseActions(
				{ filter: 'all' },
				moderator
			);
			expect(
				courseLog.actions.map((action) => [action.kind, action.post?.id, action.canRestore])
			).toEqual([
				['post-removed', reRemovedPostId, true],
				['post-restored', reRemovedPostId, false],
				['post-removed', reRemovedPostId, false],
				['post-removed', moderatedPostId, true]
			]);
			await expect(
				moderationLogService.listActions({ filter: 'all' }, moderator)
			).rejects.toThrow();
			await expect(
				moderationLogService.listAssignedCourseActions({ filter: 'all' }, member)
			).rejects.toThrow();

			const stillRemoved = await moderationLogService.listActions(
				{ filter: 'still-removed' },
				administrator
			);
			expect(stillRemoved.actions.map((action) => action.post?.id)).toEqual([
				reRemovedPostId,
				otherPostId,
				moderatedPostId
			]);
			// Restoring by an older removal's time can't undo the newer removal.
			const reRemovals = courseLog.actions.filter(
				(action) => action.kind === 'post-removed' && action.post?.id === reRemovedPostId
			);
			const olderRemoval = reRemovals.find((action) => !action.canRestore);
			if (!olderRemoval) throw new Error('The older removal should be listed.');
			expect(
				await postService.restorePost(
					reRemovedPostId,
					moderator,
					(await moderationLogService.findRemovalTime(
						olderRemoval.id,
						reRemovedPostId,
						moderator
					)) ?? undefined
				)
			).toBe(false);
			expect(
				await moderationLogService.findRemovalTime(olderRemoval.id, reRemovedPostId, member)
			).toBeNull();
			expect(await postService.restorePost(moderatedPostId, moderator)).toBe(true);
			const courseStillRemoved = await moderationLogService.listAssignedCourseActions(
				{ filter: 'still-removed' },
				moderator
			);
			expect(courseStillRemoved.actions.map((action) => action.post?.id)).toEqual([
				reRemovedPostId
			]);

			// Older actions page back through the whole log without repeats.
			const longAgo = Date.now() - 24 * 60 * 60 * 1000;
			await database.collection('moderationActions').insertMany(
				Array.from({ length: 60 }, (_, index) => ({
					kind: 'post-locked',
					actorId: new ObjectId(administrator.id),
					courseId: otherCourseId,
					postId: new ObjectId(otherPostId),
					memberId: null,
					reason: null,
					note: null,
					// Pairs share a timestamp, offset by one so the first page ends inside a pair.
					createdAt: new Date(longAgo - Math.floor((index + 1) / 2) * 1000)
				}))
			);
			const totalActions = await database.collection('moderationActions').countDocuments();
			const firstPage = await moderationLogService.listActions({ filter: 'all' }, administrator);
			expect(firstPage.actions).toHaveLength(50);
			if (!firstPage.nextCursor) throw new Error('The log should have a second page.');
			const secondPage = await moderationLogService.listActions(
				{ filter: 'all', after: firstPage.nextCursor },
				administrator
			);
			expect(secondPage.nextCursor).toBeNull();
			const pagedIds = [...firstPage.actions, ...secondPage.actions].map((action) => action.id);
			expect(pagedIds).toHaveLength(totalActions);
			expect(new Set(pagedIds).size).toBe(totalActions);
		} finally {
			await database.dropDatabase();
			await client.close();
			vi.restoreAllMocks();
		}
	},
	30_000
);

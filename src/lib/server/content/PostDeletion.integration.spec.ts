import { expect, it, vi } from 'vitest';
import { MongoClient, ObjectId, type Db } from 'mongodb';
import { removePostSchema } from '#lib/contracts/ModerationContract.ts';
import {
	createPostSchema,
	createReplySchema,
	postListQuerySchema
} from '#lib/contracts/PostContract.ts';
import { AccessDeniedError } from '#lib/server/access/AccessPolicy.ts';
import { moderationLogService } from '#lib/server/moderation/ModerationLogService.ts';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { postService } from './PostService.ts';
import { profileActivityService } from './ProfileActivityService.ts';
import { replyService } from './ReplyService.ts';
import { reviewService } from './ReviewService.ts';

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

function insertReview(
	database: Db,
	course: { courseId: ObjectId; spaceId: ObjectId },
	author: ApplicationUser
): Promise<unknown> {
	const now = new Date();
	return database.collection('posts').insertOne({
		_id: new ObjectId(),
		...course,
		kind: 'review',
		authorId: new ObjectId(author.id),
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
}

/** Opt in against a throwaway local replica set, never the application's configured database. */
it.skipIf(!testMongoDbUri)(
	'deletes a post down to a placeholder and keeps a removed review as its author’s one review',
	async () => {
		if (!testMongoDbUri || !/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(testMongoDbUri)) {
			throw new Error('TEST_MONGODB_URI must point to a local 127.0.0.1 port.');
		}
		const client = new MongoClient(testMongoDbUri);
		const database = client.db(`deletion_verification_${new ObjectId().toHexString()}`);
		vi.spyOn(mongoClientProvider, 'getDatabase').mockReturnValue(database);
		vi.spyOn(mongoClientProvider, 'startSession').mockImplementation(() => client.startSession());
		try {
			await client.connect();
			await DatabaseIndexInitializer.ensureIndexes();
			const administrator = createUser('platform_admin', 'administrator');
			const author = createUser('sam_r', 'member');
			const reader = createUser('ana_l', 'member');
			const course = { courseId: new ObjectId(), spaceId: new ObjectId() };
			const courseIdText = course.courseId.toHexString();
			await database.collection('courses').insertOne({
				_id: course.courseId,
				code: 'CISY 8503',
				spaceId: course.spaceId,
				institutionId: new ObjectId()
			});
			await database.collection('users').insertMany(
				[administrator, author, reader].map((user) => ({
					_id: new ObjectId(user.id),
					clerkUserId: user.clerkUserId,
					role: user.role,
					status: 'active',
					username: user.profile?.username,
					displayName: user.profile?.displayName
				}))
			);

			const created = await postService.createPost(
				courseIdText,
				createPostSchema.parse({
					kind: 'question',
					title: 'Where is lab 3?',
					bodyMarkdown: 'My email is in here.'
				}),
				author
			);
			if (created.kind !== 'created') throw new Error('The post was not created.');
			const postId = created.post.id;
			const imageId = new ObjectId();
			await database.collection('images').insertOne({
				_id: imageId,
				uploaderId: new ObjectId(author.id),
				postId: new ObjectId(postId),
				state: 'attached'
			});
			await database
				.collection('posts')
				.updateOne(
					{ _id: new ObjectId(postId) },
					{ $set: { images: [{ imageId, altText: 'Lab', width: 10, height: 10 }] } }
				);
			const reply = await replyService.createReply(
				postId,
				createReplySchema.parse({ bodyMarkdown: 'Room 204.', submissionId: crypto.randomUUID() }),
				reader
			);
			expect(reply.kind).toBe('created');

			await expect(postService.deletePost(postId, reader)).rejects.toBeInstanceOf(
				AccessDeniedError
			);
			expect(await postService.deletePost(postId, author)).toBe(true);
			expect(await postService.deletePost(postId, author)).toBe(false);
			expect(await postService.getPost(postId, reader)).toMatchObject({
				isDeleted: true,
				title: '',
				bodyMarkdown: '',
				images: [],
				viewerPermissions: {
					canChooseAcceptedReply: false,
					canLock: false,
					canRemove: false,
					canEditReview: false,
					canDelete: false
				}
			});
			expect((await replyService.listReplies(postId, {}, reader))?.replies).toHaveLength(1);
			expect(
				(await postService.listPosts(courseIdText, postListQuerySchema.parse({}), reader))?.posts
			).toEqual([]);
			expect(await database.collection('images').findOne({ _id: imageId })).toMatchObject({
				state: 'deleting'
			});

			// A published review: deleting it drops it from the statistics and frees the author to write again.
			await insertReview(database, course, author);
			expect((await reviewService.getCourseContext(courseIdText, author))?.statistics).toEqual({
				reviewCount: 1,
				averageWorkload: 4,
				wouldTakeAgainPercentage: 100
			});
			const ownReviewId = (await reviewService.getCourseContext(courseIdText, author))?.ownReviewId;
			if (!ownReviewId) throw new Error('The review was not found.');
			expect(await postService.deletePost(ownReviewId, author)).toBe(true);
			expect(await reviewService.getCourseContext(courseIdText, author)).toMatchObject({
				statistics: { reviewCount: 0, averageWorkload: null },
				ownReviewId: null,
				isOwnReviewRemoved: false
			});
			await insertReview(database, course, author);

			// A removed review: deleting it keeps it as the author's one review.
			await insertReview(database, course, reader);
			const readerReviewId = (await reviewService.getCourseContext(courseIdText, reader))
				?.ownReviewId;
			if (!readerReviewId) throw new Error('The review was not found.');
			expect(
				await postService.removePost(
					readerReviewId,
					removePostSchema.parse({ reason: 'spam' }),
					administrator
				)
			).toBe(true);
			expect(await reviewService.getCourseContext(courseIdText, reader)).toMatchObject({
				ownReviewId: readerReviewId,
				isOwnReviewRemoved: true
			});
			// Only its author learns that the removed review exists, and sees it among their reviews.
			expect(await postService.deletePost(readerReviewId, author)).toBe(false);
			expect(
				await profileActivityService.listOwnActivity({ type: 'reviews' }, reader)
			).toMatchObject({ posts: [{ id: readerReviewId, isRemoved: true }] });
			expect(await postService.deletePost(readerReviewId, reader)).toBe(true);
			expect(await postService.restorePost(readerReviewId, administrator)).toBe(false);
			// Deleting doesn't bring back a removed thread or its replies.
			expect(await postService.getPost(readerReviewId, author)).toBeNull();
			expect(await replyService.listReplies(readerReviewId, {}, author)).toBeNull();
			expect(
				await profileActivityService.listOwnActivity({ type: 'reviews' }, reader)
			).toMatchObject({ posts: [] });
			expect(await reviewService.getCourseContext(courseIdText, reader)).toMatchObject({
				ownReviewId: null,
				isOwnReviewRemoved: true
			});
			await expect(insertReview(database, course, reader)).rejects.toMatchObject({ code: 11000 });

			const [removal] = (await moderationLogService.listActions(administrator)).actions;
			expect(removal).toMatchObject({
				kind: 'post-removed',
				reason: 'spam',
				post: { id: readerReviewId, title: '', isRemoved: false, isDeleted: true }
			});
		} finally {
			await database.dropDatabase();
			await client.close();
			vi.restoreAllMocks();
		}
	},
	30_000
);

import { expect, it, vi } from 'vitest';
import { MongoClient, ObjectId } from 'mongodb';
import sharp from 'sharp';
import {
	createPostSchema,
	createReplySchema,
	updatePostSchema,
	updateReplySchema
} from '#lib/contracts/PostContract.ts';
import { courseRepository } from '#lib/server/catalog/CourseRepository.ts';
import { FixedWindowRateLimiter } from '#lib/server/limits/FixedWindowRateLimiter.ts';
import { imageRepository } from '#lib/server/media/ImageRepository.ts';
import { ImageService } from '#lib/server/media/ImageService.ts';
import type { ImageObjectStore } from '#lib/server/media/R2ImageObjectStore.ts';
import { mentionService } from '#lib/server/mentions/MentionService.ts';
import { courseModerationAccess } from '#lib/server/moderation/CourseModerationAccess.ts';
import { moderationActionRepository } from '#lib/server/moderation/ModerationActionRepository.ts';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { profanityFilter } from '#lib/server/profanity/ProfanityFilter.ts';
import type { ContentEventPublisher } from '#lib/server/realtime/ContentEventPublisher.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { postRepository } from './PostRepository.ts';
import { PostService } from './PostService.ts';
import { reactionRepository } from './ReactionRepository.ts';
import { replyRepository } from './ReplyRepository.ts';
import { ReplyService } from './ReplyService.ts';
import { reviewRepository } from './ReviewRepository.ts';

const testMongoDbUri = process.env.TEST_MONGODB_URI;

class InMemoryObjectStore implements ImageObjectStore {
	readonly objects = new Map<string, Buffer>();

	async put(objectKey: string, data: Buffer): Promise<void> {
		this.objects.set(objectKey, data);
	}

	async get(): Promise<ReadableStream<Uint8Array> | null> {
		return null;
	}

	async delete(objectKey: string): Promise<void> {
		this.objects.delete(objectKey);
	}
}

function createUser(username: string): ApplicationUser {
	return {
		id: new ObjectId().toHexString(),
		clerkUserId: username,
		role: 'member',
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
	'lets authors edit their own questions and replies, swapping images, until a moderator removes the thread',
	async () => {
		if (!testMongoDbUri || !/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(testMongoDbUri)) {
			throw new Error('TEST_MONGODB_URI must point to a local 127.0.0.1 port.');
		}
		const client = new MongoClient(testMongoDbUri);
		const database = client.db(`content_editing_${new ObjectId().toHexString()}`);
		vi.spyOn(mongoClientProvider, 'getDatabase').mockReturnValue(database);
		vi.spyOn(mongoClientProvider, 'startSession').mockImplementation(() => client.startSession());
		try {
			await client.connect();
			await DatabaseIndexInitializer.ensureIndexes();
			const objectStore = new InMemoryObjectStore();
			const images = new ImageService(
				imageRepository,
				objectStore,
				new FixedWindowRateLimiter(100, 60_000)
			);
			const events = {
				publishPostCreated: vi.fn(),
				publishReplyCreated: vi.fn(),
				publishPostEdited: vi.fn(),
				publishReplyEdited: vi.fn(),
				publishReplyDeleted: vi.fn(),
				publishPostLockChanged: vi.fn(),
				publishPostRemoved: vi.fn(),
				publishReactionChanged: vi.fn(),
				publishMentionCreated: vi.fn()
			} satisfies ContentEventPublisher;
			// One post a minute shows edits aren't counted against the creation limit.
			const posts = new PostService(
				postRepository,
				replyRepository,
				reviewRepository,
				courseRepository,
				events,
				courseModerationAccess,
				mentionService,
				images,
				moderationActionRepository,
				new FixedWindowRateLimiter(1, 60_000),
				profanityFilter
			);
			const replies = new ReplyService(
				replyRepository,
				postRepository,
				events,
				mentionService,
				images,
				new FixedWindowRateLimiter(1, 60_000),
				profanityFilter,
				reactionRepository
			);
			const author = createUser('author');
			const reader = createUser('reader');
			await database.collection('users').insertMany(
				[author, reader].map((user) => ({
					_id: new ObjectId(user.id),
					clerkUserId: user.clerkUserId,
					username: user.clerkUserId,
					displayName: user.clerkUserId
				}))
			);
			const courseId = new ObjectId();
			await database.collection('courses').insertOne({
				_id: courseId,
				institutionId: new ObjectId(),
				normalizedCode: 'CISY8503'
			});
			const photo = await sharp({
				create: { width: 40, height: 20, channels: 3, background: '#3366cc' }
			})
				.png()
				.toBuffer();
			const upload = async (uploader: ApplicationUser) => {
				const result = await images.uploadImage(async () => photo, uploader);
				if (result.kind !== 'uploaded') throw new Error(`Upload failed: ${result.kind}`);
				return result.image.id;
			};
			const usedBytes = async () =>
				(await database.collection('imageStorageUsage').findOne({ _id: 'r2' as never }))
					?.usedBytes as number;
			const storedBytes = async () =>
				(await database.collection('images').find().toArray()).reduce(
					(total, image) => total + (image.byteSize as number),
					0
				);

			const [keptImageId, droppedImageId] = [await upload(author), await upload(author)];
			const created = await posts.createPost(
				courseId.toHexString(),
				createPostSchema.parse({
					kind: 'question',
					title: 'Exam room?',
					bodyMarkdown: 'Where is the exam?',
					images: [
						{ imageId: keptImageId, altText: 'Old description' },
						{ imageId: droppedImageId, altText: 'A map' }
					]
				}),
				author
			);
			if (created.kind !== 'created') throw new Error(`Post failed: ${created.kind}`);
			const postId = created.post.id;
			expect(created.post.viewerPermissions.canEditPost).toBe(true);

			// Someone else can't edit it, and nothing changes.
			const newImageId = await upload(author);
			const edit = updatePostSchema.parse({
				title: 'Exam room moved?',
				bodyMarkdown: 'Is the exam still in room 101?',
				images: [
					{ imageId: newImageId, altText: 'The new room' },
					{ imageId: keptImageId, altText: 'New description' }
				]
			});
			expect(await posts.updatePost(postId, edit, reader)).toEqual({ kind: 'post-not-found' });

			const edited = await posts.updatePost(postId, edit, author);
			if (edited.kind !== 'updated') throw new Error(`Edit failed: ${edited.kind}`);
			expect(edited.post).toMatchObject({
				title: 'Exam room moved?',
				bodyMarkdown: 'Is the exam still in room 101?',
				editedAt: expect.any(String),
				images: [
					{ id: newImageId, altText: 'The new room' },
					{ id: keptImageId, altText: 'New description' }
				]
			});
			expect(events.publishPostEdited).toHaveBeenCalledExactlyOnceWith({
				courseId: courseId.toHexString(),
				postId
			});
			// The dropped image is deleted once the edit commits, bytes and count included.
			await vi.waitFor(async () =>
				expect(
					await database.collection('images').countDocuments({ _id: new ObjectId(droppedImageId) })
				).toBe(0)
			);
			expect(objectStore.objects.size).toBe(2);
			expect(await usedBytes()).toBe(await storedBytes());

			// Another person's upload can't be slipped into an edit.
			const readerImageId = await upload(reader);
			expect(
				await posts.updatePost(
					postId,
					updatePostSchema.parse({
						...edit,
						images: [{ imageId: readerImageId, altText: 'Not mine' }]
					}),
					author
				)
			).toEqual({ kind: 'image-unavailable' });
			expect((await posts.getPost(postId, author))?.images).toHaveLength(2);

			const replyImageId = await upload(reader);
			const replied = await replies.createReply(
				postId,
				createReplySchema.parse({
					bodyMarkdown: 'Room 101.',
					submissionId: crypto.randomUUID(),
					images: [{ imageId: replyImageId, altText: 'The door' }]
				}),
				reader
			);
			if (replied.kind !== 'created') throw new Error(`Reply failed: ${replied.kind}`);
			const replyId = replied.reply.id;
			const replyEdit = updateReplySchema.parse({ bodyMarkdown: 'Room 102, actually.' });
			expect(await replies.updateReply(postId, replyId, replyEdit, author)).toEqual({
				kind: 'reply-not-found'
			});
			const listedForAuthor = await replies.listReplies(postId, {}, author);
			expect(listedForAuthor?.replies[0].viewerPermissions.canEdit).toBe(false);

			const editedReply = await replies.updateReply(postId, replyId, replyEdit, reader);
			if (editedReply.kind !== 'updated') throw new Error(`Edit failed: ${editedReply.kind}`);
			expect(editedReply.reply).toMatchObject({
				bodyMarkdown: 'Room 102, actually.',
				images: [],
				editedAt: expect.any(String),
				viewerPermissions: { canEdit: true }
			});
			expect(events.publishReplyEdited).toHaveBeenCalledExactlyOnceWith({
				courseId: courseId.toHexString(),
				postId,
				replyId
			});
			await vi.waitFor(async () =>
				expect(
					await database.collection('images').countDocuments({ _id: new ObjectId(replyImageId) })
				).toBe(0)
			);

			// Once a moderator removes the thread, neither author can edit.
			await mongoClientProvider.runInTransaction((session) =>
				postRepository.markRemoved(
					new ObjectId(postId),
					new ObjectId(reader.id),
					new Date(),
					session
				)
			);
			expect(await posts.updatePost(postId, edit, author)).toEqual({ kind: 'post-not-found' });
			expect(await replies.updateReply(postId, replyId, replyEdit, reader)).toEqual({
				kind: 'reply-not-found'
			});
		} finally {
			await database.dropDatabase().catch(() => undefined);
			await client.close();
			vi.restoreAllMocks();
		}
	}
);

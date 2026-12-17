import { reactionRepository } from '#lib/server/content/ReactionRepository.ts';
import { expect, it, vi } from 'vitest';
import { MongoClient, ObjectId } from 'mongodb';
import { createPostSchema, createReplySchema } from '#lib/contracts/PostContract.ts';
import sharp from 'sharp';
import { courseRepository } from '#lib/server/catalog/CourseRepository.ts';
import { postRepository } from '#lib/server/content/PostRepository.ts';
import { PostService } from '#lib/server/content/PostService.ts';
import { replyRepository } from '#lib/server/content/ReplyRepository.ts';
import { ReplyService } from '#lib/server/content/ReplyService.ts';
import { reviewRepository } from '#lib/server/content/ReviewRepository.ts';
import { FixedWindowRateLimiter } from '#lib/server/limits/FixedWindowRateLimiter.ts';
import { mentionService } from '#lib/server/mentions/MentionService.ts';
import { moderationActionRepository } from '#lib/server/moderation/ModerationActionRepository.ts';
import { courseModerationAccess } from '#lib/server/moderation/CourseModerationAccess.ts';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { contentEventPublisher } from '#lib/server/realtime/ContentEventPublisher.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { ImageAdministrationService } from './ImageAdministrationService.ts';
import { imageRepository } from './ImageRepository.ts';
import { IMAGE_STORAGE_LIMIT_BYTES, ImageService } from './ImageService.ts';
import type { ImageObjectStore } from './R2ImageObjectStore.ts';
import { profanityFilter } from '#lib/server/profanity/ProfanityFilter.ts';

const testMongoDbUri = process.env.TEST_MONGODB_URI;

class InMemoryObjectStore implements ImageObjectStore {
	readonly objects = new Map<string, Buffer>();

	async put(objectKey: string, data: Buffer): Promise<void> {
		this.objects.set(objectKey, data);
	}

	async get(objectKey: string): Promise<ReadableStream<Uint8Array> | null> {
		const data = this.objects.get(objectKey);
		return data ? new Blob([new Uint8Array(data)]).stream() : null;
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
	'stores, attaches, delivers, hides, and sweeps images with an exact byte count',
	async () => {
		if (!testMongoDbUri || !/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(testMongoDbUri)) {
			throw new Error('TEST_MONGODB_URI must point to a local 127.0.0.1 port.');
		}
		const client = new MongoClient(testMongoDbUri);
		const database = client.db(`image_verification_${new ObjectId().toHexString()}`);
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
			const posts = new PostService(
				postRepository,
				replyRepository,
				reviewRepository,
				courseRepository,
				contentEventPublisher,
				courseModerationAccess,
				mentionService,
				images,
				moderationActionRepository,
				new FixedWindowRateLimiter(100, 60_000),
				profanityFilter
			);
			const replies = new ReplyService(
				replyRepository,
				postRepository,
				contentEventPublisher,
				mentionService,
				images,
				new FixedWindowRateLimiter(100, 60_000),
				profanityFilter,
				reactionRepository
			);
			const author = createUser('author');
			const reader = createUser('reader');
			// Threads and replies read their authors from the users collection.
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
			const usedBytes = async () =>
				(await database.collection('imageStorageUsage').findOne({ _id: 'r2' as never }))
					?.usedBytes as number;
			const storedBytes = async () =>
				(await database.collection('images').find().toArray()).reduce(
					(total, image) => total + (image.byteSize as number),
					0
				);

			// A large PNG with camera metadata comes back as a smaller WebP without it.
			const photo = await sharp({
				create: { width: 4000, height: 1000, channels: 3, background: '#3366cc' }
			})
				.png()
				.withExif({ IFD0: { Copyright: 'Private camera details' } })
				.toBuffer();
			const upload = await images.uploadImage(async () => photo, author);
			if (upload.kind !== 'uploaded') throw new Error(`Upload failed: ${upload.kind}`);
			expect(upload.image).toMatchObject({ width: 2048, height: 512 });
			const [storedObject] = objectStore.objects.values();
			const storedMetadata = await sharp(storedObject).metadata();
			expect(storedMetadata.format).toBe('webp');
			expect(storedMetadata.exif).toBeUndefined();
			expect(await usedBytes()).toBe(storedObject.byteLength);

			expect((await images.uploadImage(async () => Buffer.from('not an image'), author)).kind).toBe(
				'unsupported-type'
			);
			expect((await images.uploadImage(async () => null, author)).kind).toBe('too-large');

			const request = createPostSchema.parse({
				kind: 'discussion',
				title: 'Diagram',
				bodyMarkdown: 'See the attached diagram.',
				images: [{ imageId: upload.image.id, altText: 'A blue bar' }]
			});
			// Someone else can't publish another person's upload.
			expect(await posts.createPost(courseId.toHexString(), request, reader)).toEqual({
				kind: 'image-unavailable'
			});
			expect(await database.collection('posts').countDocuments()).toBe(0);
			expect(await images.openImage(upload.image.id, reader)).toBeNull();

			const created = await posts.createPost(courseId.toHexString(), request, author);
			if (created.kind !== 'created') throw new Error(`Post failed: ${created.kind}`);
			expect(created.post.images).toEqual([
				{ id: upload.image.id, altText: 'A blue bar', width: 2048, height: 512 }
			]);
			// The same image can't be attached twice.
			expect((await posts.createPost(courseId.toHexString(), request, author)).kind).toBe(
				'image-unavailable'
			);

			const delivered = await images.openImage(upload.image.id, reader);
			if (!delivered) throw new Error('The image was not delivered.');
			expect(Buffer.from(await new Response(delivered).arrayBuffer())).toEqual(storedObject);

			// A reply's image is claimed with the reply, and a retried submission returns it unchanged.
			const replyUpload = await images.uploadImage(async () => photo, reader);
			if (replyUpload.kind !== 'uploaded') throw new Error('Reply upload failed.');
			const replyRequest = {
				bodyMarkdown: 'Here is mine.',
				submissionId: crypto.randomUUID(),
				images: [{ imageId: replyUpload.image.id, altText: 'Another bar' }]
			};
			const repliedWithImage = await replies.createReply(
				created.post.id,
				createReplySchema.parse(replyRequest),
				reader
			);
			if (repliedWithImage.kind !== 'created')
				throw new Error(`Reply failed: ${repliedWithImage.kind}`);
			expect(repliedWithImage.reply.images).toEqual([
				{ id: replyUpload.image.id, altText: 'Another bar', width: 2048, height: 512 }
			]);
			expect(
				await replies.createReply(created.post.id, createReplySchema.parse(replyRequest), reader)
			).toEqual(repliedWithImage);
			expect(
				await replies.createReply(
					created.post.id,
					createReplySchema.parse({ ...replyRequest, submissionId: crypto.randomUUID() }),
					reader
				)
			).toEqual({ kind: 'image-unavailable' });
			expect(await database.collection('replies').countDocuments()).toBe(1);
			expect(await images.openImage(replyUpload.image.id, author)).not.toBeNull();

			await mongoClientProvider.runInTransaction((session) =>
				postRepository.markRemoved(
					new ObjectId(created.post.id),
					new ObjectId(reader.id),
					new Date(),
					session
				)
			);
			expect(await images.openImage(upload.image.id, reader)).toBeNull();
			expect(await images.openImage(replyUpload.image.id, author)).toBeNull();

			// An upload nobody published for a day is swept, bytes and count included.
			const abandoned = await images.uploadImage(async () => photo, author);
			if (abandoned.kind !== 'uploaded') throw new Error('Second upload failed.');
			// The upload starts a sweep of its own; let it finish before backdating.
			await images.sweepAbandonedUploads();
			await database
				.collection('images')
				.updateOne(
					{ _id: new ObjectId(abandoned.image.id) },
					{ $set: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } }
				);
			expect(objectStore.objects.size).toBe(3);
			const third = await images.uploadImage(async () => photo, author);
			await images.sweepAbandonedUploads();
			expect(third.kind).toBe('uploaded');
			expect(
				await database.collection('images').countDocuments({
					_id: new ObjectId(abandoned.image.id)
				})
			).toBe(0);
			expect(objectStore.objects.size).toBe(3);
			expect(await usedBytes()).toBe(await storedBytes());

			// Administrators see usage and every image, and deleting one takes it out of its reply and
			// frees its quota.
			if (third.kind !== 'uploaded') throw new Error('Third upload failed.');
			const administration = new ImageAdministrationService(
				imageRepository,
				images,
				postRepository,
				replyRepository,
				contentEventPublisher
			);
			const administrator: ApplicationUser = {
				...createUser('platform_admin'),
				role: 'administrator'
			};
			await expect(administration.listStoredImages({ filter: 'all' }, reader)).rejects.toThrow();
			const listed = await administration.listStoredImages({ filter: 'all' }, administrator);
			expect(listed.usedBytes).toBe(await storedBytes());
			expect(listed.images.map((image) => image.id)).toEqual([
				third.image.id,
				replyUpload.image.id,
				upload.image.id
			]);
			expect(listed.images[0]).toMatchObject({
				state: 'pending',
				uploader: { username: 'author' },
				attachedTo: null
			});
			expect(listed.images[1].attachedTo).toMatchObject({
				postId: created.post.id,
				postState: 'removed',
				replyId: repliedWithImage.reply.id,
				altText: 'Another bar'
			});
			expect(listed.images[2].attachedTo?.altText).toBe('A blue bar');
			const unattached = await administration.listStoredImages(
				{ filter: 'unattached' },
				administrator
			);
			expect(unattached.images.map((image) => image.id)).toEqual([third.image.id]);

			await expect(
				administration.deleteStoredImage(replyUpload.image.id, { seenAs: 'attached' }, reader)
			).rejects.toThrow();
			// An image attached since the administrator saw it unattached is left in its reply.
			expect(
				await administration.deleteStoredImage(
					replyUpload.image.id,
					{ seenAs: 'unattached' },
					administrator
				)
			).toBe('changed');
			expect(
				await administration.deleteStoredImage(
					replyUpload.image.id,
					{ seenAs: 'attached' },
					administrator
				)
			).toBe('deleted');
			expect(
				await administration.deleteStoredImage(
					replyUpload.image.id,
					{ seenAs: 'attached' },
					administrator
				)
			).toBe('not-found');
			expect(
				await database
					.collection('replies')
					.findOne({ _id: new ObjectId(repliedWithImage.reply.id) })
			).not.toHaveProperty('images');
			expect(objectStore.objects.size).toBe(2);
			expect(await usedBytes()).toBe(await storedBytes());
			// An upload still in flight could land after its record is gone, so it's left alone.
			const thirdImageFilter = { _id: new ObjectId(third.image.id) };
			await database
				.collection('images')
				.updateOne(thirdImageFilter, { $set: { state: 'uploading' } });
			expect(
				await administration.deleteStoredImage(
					third.image.id,
					{ seenAs: 'unattached' },
					administrator
				)
			).toBe('still-uploading');
			await database
				.collection('images')
				.updateOne(thirdImageFilter, { $set: { state: 'pending' } });

			// At the limit, nothing more is stored and nothing already stored changes.
			const bytesBeforeLimit = await usedBytes();
			await database
				.collection('imageStorageUsage')
				.updateOne({ _id: 'r2' as never }, { $set: { usedBytes: IMAGE_STORAGE_LIMIT_BYTES - 10 } });
			expect((await images.uploadImage(async () => photo, author)).kind).toBe('storage-full');
			expect(objectStore.objects.size).toBe(2);
			expect(await database.collection('images').countDocuments()).toBe(2);
			expect(bytesBeforeLimit).toBe(await storedBytes());
		} finally {
			await database.dropDatabase().catch(() => undefined);
			await client.close();
			vi.restoreAllMocks();
		}
	},
	30_000
);

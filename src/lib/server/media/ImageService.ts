import { ObjectId, type ClientSession } from 'mongodb';
import {
	imageIdSchema,
	type ImageUploadResponse,
	type PostImageAttachment
} from '#lib/contracts/ImageContract.ts';
import { AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import { postRepository, type PostRepository } from '#lib/server/content/PostRepository.ts';
import type { PostImage } from '#lib/server/content/Post.ts';
import { FixedWindowRateLimiter } from '#lib/server/limits/FixedWindowRateLimiter.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { ImageProcessor } from './ImageProcessor.ts';
import { imageRepository, type ImageRepository } from './ImageRepository.ts';
import { R2ImageObjectStore, type ImageObjectStore } from './R2ImageObjectStore.ts';
import { SerialTaskQueue } from './SerialTaskQueue.ts';
import type { ImageDocument } from './StoredImage.ts';

/** Stays under R2's 10 GB free tier, leaving room for rounding and anything else in the bucket. */
export const IMAGE_STORAGE_LIMIT_BYTES = 9_500_000_000;
const UPLOADS_PER_HOUR = 30;
const HOUR_IN_MILLISECONDS = 60 * 60 * 1000;
/** Uploads that no post claimed within this time are deleted. */
const ABANDONED_UPLOAD_AGE_MILLISECONDS = 24 * HOUR_IN_MILLISECONDS;
const ABANDONED_UPLOADS_PER_SWEEP = 10;

export type ImageUploadResult =
	| { kind: 'uploaded'; image: ImageUploadResponse }
	| { kind: 'uploads-disabled' }
	| { kind: 'rate-limited' }
	| { kind: 'unsupported-type' }
	| { kind: 'too-large' }
	| { kind: 'unreadable' }
	| { kind: 'storage-full' };

/** Reads the request body, returning null once it passes the size limit. */
export type ImageBodyReader = () => Promise<Buffer | null>;

/**
 * Uploads, attaches, and delivers post images. Records live in MongoDB and bytes in R2; every read
 * goes through the application, so access is checked on each request and removal takes effect
 * at once.
 */
export class ImageService {
	/** Decoding a large image takes much of the instance's memory, so uploads run one at a time. */
	private readonly uploadQueue = new SerialTaskQueue();

	constructor(
		private readonly images: ImageRepository,
		private readonly posts: PostRepository,
		private readonly objectStore: ImageObjectStore | null,
		private readonly uploadsByUser: FixedWindowRateLimiter
	) {}

	get areUploadsEnabled(): boolean {
		return this.objectStore !== null;
	}

	async uploadImage(
		readBody: ImageBodyReader,
		actor: ApplicationUser | null
	): Promise<ImageUploadResult> {
		const uploader = AccessPolicy.requireOnboardedUser(actor);
		const objectStore = this.objectStore;
		if (!objectStore) return { kind: 'uploads-disabled' };
		if (!this.uploadsByUser.tryAcquire(uploader.id)) return { kind: 'rate-limited' };

		return this.uploadQueue.run(async () => {
			const upload = await readBody();
			if (!upload) return { kind: 'too-large' };
			const processing = await ImageProcessor.process(upload);
			if (processing.kind !== 'processed') return processing;
			await this.sweepAbandonedUploads(objectStore);

			const { image: processed } = processing;
			const imageId = new ObjectId();
			const image: ImageDocument = {
				_id: imageId,
				uploaderId: new ObjectId(uploader.id),
				postId: null,
				state: 'uploading',
				objectKey: `images/${imageId.toHexString()}.webp`,
				byteSize: processed.data.byteLength,
				width: processed.width,
				height: processed.height,
				createdAt: new Date()
			};
			const isRecorded = await this.inTransaction((session) =>
				this.images.insertWithinLimit(image, IMAGE_STORAGE_LIMIT_BYTES, session)
			);
			if (!isRecorded) return { kind: 'storage-full' };
			try {
				await objectStore.put(image.objectKey, processed.data, processed.mimeType);
			} catch (cause) {
				// The object may or may not exist; deleting both keeps the count true either way.
				await this.deleteImage(image, objectStore).catch(() => undefined);
				throw cause;
			}
			await this.images.markPending(imageId);
			return {
				kind: 'uploaded',
				image: { id: imageId.toHexString(), width: image.width, height: image.height }
			};
		});
	}

	/**
	 * Claims the uploader's waiting images for a new post inside its transaction. Returns null when
	 * any of them can't be claimed, so the caller aborts and nothing is attached.
	 */
	async attachToPost(
		attachments: readonly PostImageAttachment[],
		uploaderId: ObjectId,
		postId: ObjectId,
		session: ClientSession
	): Promise<PostImage[] | null> {
		const postImages: PostImage[] = [];
		for (const { imageId, altText } of attachments) {
			const image = await this.images.attach(new ObjectId(imageId), uploaderId, postId, session);
			if (!image) return null;
			postImages.push({ imageId: image._id, altText, width: image.width, height: image.height });
		}
		return postImages;
	}

	/** The image's bytes, or null unless it belongs to a post the reader can still see. */
	async openImage(
		imageId: string,
		actor: ApplicationUser | null
	): Promise<ReadableStream<Uint8Array> | null> {
		AccessPolicy.requireAdmittedUser(actor);
		const parsedImageId = imageIdSchema.safeParse(imageId);
		if (!parsedImageId.success || !this.objectStore) return null;
		const image = await this.images.findAttached(new ObjectId(parsedImageId.data));
		if (!image?.postId || !(await this.posts.exists(image.postId))) return null;
		return this.objectStore.get(image.objectKey);
	}

	private async sweepAbandonedUploads(objectStore: ImageObjectStore): Promise<void> {
		const createdBefore = new Date(Date.now() - ABANDONED_UPLOAD_AGE_MILLISECONDS);
		const abandoned = await this.images.findAbandoned(createdBefore, ABANDONED_UPLOADS_PER_SWEEP);
		for (const image of abandoned) await this.deleteImage(image, objectStore);
	}

	/**
	 * Claims the image so no post can attach it, then deletes the bytes before the record, so a
	 * failure leaves a claimed record that the next sweep retries.
	 */
	private async deleteImage(image: ImageDocument, objectStore: ImageObjectStore): Promise<void> {
		if (!(await this.images.claimForDeletion(image._id))) return;
		await objectStore.delete(image.objectKey);
		await this.inTransaction((session) => this.images.delete(image._id, session));
	}

	private async inTransaction<Result>(
		operation: (session: ClientSession) => Promise<Result>
	): Promise<Result> {
		const session = mongoClientProvider.startSession();
		try {
			return await session.withTransaction(() => operation(session));
		} finally {
			await session.endSession();
		}
	}
}

export const imageService = new ImageService(
	imageRepository,
	postRepository,
	R2ImageObjectStore.fromEnvironment(),
	new FixedWindowRateLimiter(UPLOADS_PER_HOUR, HOUR_IN_MILLISECONDS)
);

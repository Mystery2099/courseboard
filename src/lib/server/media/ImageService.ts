import { ObjectId, type ClientSession } from 'mongodb';
import {
	imageIdSchema,
	type ImageUploadResponse,
	type ImageAttachment
} from '#lib/contracts/ImageContract.ts';
import { AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import { FixedWindowRateLimiter } from '#lib/server/limits/FixedWindowRateLimiter.ts';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import type { AttachedImage } from './AttachedImage.ts';
import { ImageProcessor } from './ImageProcessor.ts';
import { imageRepository, type ImageRepository } from './ImageRepository.ts';
import { R2ImageObjectStore, type ImageObjectStore } from './R2ImageObjectStore.ts';
import { SerialTaskQueue } from './SerialTaskQueue.ts';
import type { ImageDocument, ImagePlacement } from './StoredImage.ts';

/** Stays under R2's 10 GB free tier, leaving room for rounding and anything else in the bucket. */
export const IMAGE_STORAGE_LIMIT_BYTES = 9_500_000_000;
const UPLOADS_PER_HOUR = 30;
const HOUR_IN_MILLISECONDS = 60 * 60 * 1000;
/** Uploads that no post claimed within this time are deleted. */
const ABANDONED_UPLOAD_AGE_MILLISECONDS = 24 * HOUR_IN_MILLISECONDS;
const ABANDONED_UPLOADS_PER_SWEEP = 10;
const SWEEP_TIMER_KEY = Symbol.for('courseboard.imageSweepTimer');
/** Uploads being received or waiting to be processed. Each holds up to the upload limit in memory. */
const MAX_UPLOADS_IN_PROGRESS = 4;

export type ImageUploadResult =
	| { kind: 'uploaded'; image: ImageUploadResponse }
	| { kind: 'uploads-disabled' }
	| { kind: 'busy' }
	| { kind: 'unsupported-type' }
	| { kind: 'too-large' }
	| { kind: 'unreadable' }
	| { kind: 'storage-full' };

/** Reads the request body, returning null once it passes the size limit or takes too long. */
export type ImageBodyReader = () => Promise<Buffer | null>;

/**
 * Uploads, attaches, and delivers post images. Records live in MongoDB and bytes in R2; every read
 * goes through the application, so access is checked on each request and removal takes effect
 * at once.
 */
export class ImageService {
	/** Decoding a large image takes much of the instance's memory, so decoding runs one at a time. */
	private readonly processingQueue = new SerialTaskQueue();
	private uploadsInProgress = 0;
	private runningSweep: Promise<void> | null = null;

	constructor(
		private readonly images: ImageRepository,
		private readonly objectStore: ImageObjectStore | null,
		private readonly uploadsByUser: FixedWindowRateLimiter
	) {}

	async uploadImage(
		readBody: ImageBodyReader,
		actor: ApplicationUser | null
	): Promise<ImageUploadResult> {
		const uploader = AccessPolicy.requireOnboardedUser(actor);
		const objectStore = this.objectStore;
		if (!objectStore) return { kind: 'uploads-disabled' };
		if (this.uploadsInProgress >= MAX_UPLOADS_IN_PROGRESS) return { kind: 'busy' };
		this.uploadsInProgress++;
		try {
			this.uploadsByUser.acquireOrThrow(uploader.id, 'too-many-uploads');
			// The counter document must exist before an upload can be counted against the limit.
			await DatabaseIndexInitializer.ensureIndexes();
			return await this.receiveAndStore(readBody, uploader.id, objectStore);
		} finally {
			this.uploadsInProgress--;
		}
	}

	/**
	 * Bodies arrive outside the queue, and only Sharp decoding runs serially so two simultaneous
	 * uploads can overlap their R2 and MongoDB network I/O without spiking memory.
	 */
	private async receiveAndStore(
		readBody: ImageBodyReader,
		uploaderId: string,
		objectStore: ImageObjectStore
	): Promise<ImageUploadResult> {
		const upload = await readBody();
		if (!upload) return { kind: 'too-large' };

		try {
			const processing = await this.processingQueue.run(() => ImageProcessor.process(upload));
			if (processing.kind !== 'processed') return processing;

			const { image: processed } = processing;
			const imageId = new ObjectId();
			const image: ImageDocument = {
				_id: imageId,
				uploaderId: new ObjectId(uploaderId),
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
			// A failed put may still land later, so the record stays `uploading` and counted until the
			// abandoned-upload sweep deletes the object and the record together.
			await objectStore.put(image.objectKey, processed.data, processed.mimeType);
			await this.images.markPending(imageId);
			return {
				kind: 'uploaded',
				image: { id: imageId.toHexString(), width: image.width, height: image.height }
			};
		} finally {
			// Cleanup runs after every processed attempt (including `storage-full`) so abandoned uploads
			// free quota immediately without holding up the response.
			void this.sweepAbandonedUploads();
		}
	}

	/**
	 * Claims the uploader's waiting images for a new post or reply inside its transaction. Returns
	 * null when any of them can't be claimed, so the caller aborts and nothing is attached.
	 */
	async attachImages(
		attachments: readonly ImageAttachment[],
		uploaderId: ObjectId,
		placement: ImagePlacement,
		session: ClientSession
	): Promise<AttachedImage[] | null> {
		const attachedImages: AttachedImage[] = [];
		for (const { imageId, altText } of attachments) {
			const image = await this.images.attach(new ObjectId(imageId), uploaderId, placement, session);
			if (!image) return null;
			attachedImages.push({
				imageId: image._id,
				altText,
				width: image.width,
				height: image.height
			});
		}
		return attachedImages;
	}

	/**
	 * Swaps an edited post's or reply's images inside the edit's transaction. Images still listed stay
	 * with their new descriptions, newly uploaded ones are claimed, and the rest are released, to be
	 * deleted with `deleteReleasedImages` once the edit commits. Null when a new image can't be
	 * claimed, so the caller aborts and nothing changes.
	 */
	async replaceImages(
		currentImages: readonly AttachedImage[],
		requestedImages: readonly ImageAttachment[],
		uploaderId: ObjectId,
		placement: ImagePlacement,
		session: ClientSession
	): Promise<{ images: AttachedImage[]; releasedImages: AttachedImage[] } | null> {
		const currentById = new Map(currentImages.map((image) => [image.imageId.toHexString(), image]));
		const claimedImages = await this.attachImages(
			requestedImages.filter(({ imageId }) => !currentById.has(imageId)),
			uploaderId,
			placement,
			session
		);
		if (!claimedImages) return null;
		const claimedById = new Map(claimedImages.map((image) => [image.imageId.toHexString(), image]));
		const images = requestedImages.flatMap(({ imageId, altText }) => {
			const keptImage = currentById.get(imageId);
			if (keptImage) return [{ ...keptImage, altText }];
			return claimedById.get(imageId) ?? [];
		});
		const requestedIds = new Set(requestedImages.map(({ imageId }) => imageId));
		const releasedImages = currentImages.filter(
			(image) => !requestedIds.has(image.imageId.toHexString())
		);
		await this.releaseImages(releasedImages, session);
		return { images, releasedImages };
	}

	/** Stops released images from loading, inside the deletion's or edit's transaction. */
	async releaseImages(images: readonly AttachedImage[], session: ClientSession): Promise<void> {
		if (images.length === 0) return;
		await this.images.releaseAttached(
			images.map((image) => image.imageId),
			session
		);
	}

	/**
	 * Deletes released images once the deletion or edit that released them has committed. A failure leaves them claimed,
	 * and the hourly sweep deletes them once they are a day old.
	 */
	async deleteReleasedImages(images: readonly Pick<AttachedImage, 'imageId'>[]): Promise<void> {
		const objectStore = this.objectStore;
		if (!objectStore || images.length === 0) return;
		const released = await this.images.findDeleting(images.map((image) => image.imageId));
		for (const image of released) {
			await this.deleteImage(image, objectStore).catch((cause: unknown) =>
				console.error(`Couldn't delete image ${image._id.toHexString()}:`, cause)
			);
		}
	}

	/** False when image storage isn't configured, so stored images can't be deleted either. */
	get isStorageConfigured(): boolean {
		return this.objectStore !== null;
	}

	/** Claims a deleted account's unpublished uploads, inside the account deletion's transaction. */
	async releaseUnattachedUploadsOf(uploaderId: ObjectId, session: ClientSession): Promise<void> {
		await this.images.claimUnattachedOf(uploaderId, session);
	}

	/**
	 * Deletes a deleted account's claimed uploads once its deletion has committed. Images attached to
	 * its retained posts and replies stay. A failure is left for the hourly sweep.
	 */
	async deleteReleasedUploadsOf(uploaderId: ObjectId): Promise<void> {
		const objectStore = this.objectStore;
		if (!objectStore) return;
		for (const image of await this.images.findDeletingOf(uploaderId)) {
			await this.deleteImage(image, objectStore).catch((cause: unknown) =>
				console.error(`Couldn't delete image ${image._id.toHexString()}:`, cause)
			);
		}
	}

	/**
	 * Resolves the object key when the reader can still see the post this image belongs to, directly
	 * or through one of its replies. Callers can return 304 before fetching from R2 when cached.
	 */
	async resolveReadableObjectKey(
		imageId: string,
		actor: ApplicationUser | null
	): Promise<string | null> {
		AccessPolicy.requireAdmittedUser(actor);
		const parsedImageId = imageIdSchema.safeParse(imageId);
		if (!parsedImageId.success || !this.objectStore) return null;
		return this.images.findReadableObjectKey(new ObjectId(parsedImageId.data));
	}

	/** Streams the bytes for an object key that already passed `resolveReadableObjectKey`. */
	openObject(objectKey: string): Promise<ReadableStream<Uint8Array> | null> {
		return this.objectStore ? this.objectStore.get(objectKey) : Promise.resolve(null);
	}

	/**
	 * The image's bytes, or null unless the reader can still see the post it belongs to, directly or
	 * through one of its replies.
	 */
	async openImage(
		imageId: string,
		actor: ApplicationUser | null
	): Promise<ReadableStream<Uint8Array> | null> {
		const objectKey = await this.resolveReadableObjectKey(imageId, actor);
		if (!objectKey) return null;
		return this.openObject(objectKey);
	}

	/**
	 * Sweeps now and every hour after, so abandoned uploads go even when nobody uploads again. The
	 * timer is kept per process, so a development reload replaces it instead of adding another.
	 */
	startSweeping(): void {
		const sweepTimers = globalThis as { [SWEEP_TIMER_KEY]?: ReturnType<typeof setInterval> };
		clearInterval(sweepTimers[SWEEP_TIMER_KEY]);
		if (!this.objectStore) return;
		void this.sweepAbandonedUploads();
		// Unreferenced, so the timer never keeps the process alive on its own.
		sweepTimers[SWEEP_TIMER_KEY] = setInterval(
			() => void this.sweepAbandonedUploads(),
			HOUR_IN_MILLISECONDS
		).unref();
	}

	/**
	 * Deletes a batch of uploads nobody published within a day. Runs one sweep at a time; a call
	 * during a sweep waits for it instead of starting another.
	 */
	sweepAbandonedUploads(): Promise<void> {
		const objectStore = this.objectStore;
		if (!objectStore) return Promise.resolve();
		this.runningSweep ??= this.deleteAbandonedUploads(objectStore)
			.catch((cause: unknown) => console.error("Couldn't sweep abandoned images:", cause))
			.finally(() => (this.runningSweep = null));
		return this.runningSweep;
	}

	private async deleteAbandonedUploads(objectStore: ImageObjectStore): Promise<void> {
		const createdBefore = new Date(Date.now() - ABANDONED_UPLOAD_AGE_MILLISECONDS);
		const abandoned = await this.images.findAbandoned(createdBefore, ABANDONED_UPLOADS_PER_SWEEP);
		for (const image of abandoned) {
			// A failed deletion stays claimed for the next sweep.
			await this.deleteImage(image, objectStore).catch((cause: unknown) =>
				console.error(`Couldn't delete abandoned image ${image._id.toHexString()}:`, cause)
			);
		}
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
	R2ImageObjectStore.fromEnvironment(),
	new FixedWindowRateLimiter(UPLOADS_PER_HOUR, HOUR_IN_MILLISECONDS)
);

import { ObjectId } from 'mongodb';
import {
	imageIdSchema,
	type StoredImageListQuery,
	type StoredImageListResponse,
	type StoredImageResponse
} from '#lib/contracts/ImageContract.ts';
import { AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import { postRepository, type PostRepository } from '#lib/server/content/PostRepository.ts';
import { replyRepository, type ReplyRepository } from '#lib/server/content/ReplyRepository.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { imageRepository, type ImageRepository } from './ImageRepository.ts';
import { IMAGE_STORAGE_LIMIT_BYTES, imageService, type ImageService } from './ImageService.ts';
import type { StoredImageSummary } from './StoredImage.ts';

export type StoredImageDeletionResult =
	| 'deleted'
	| 'not-found'
	| 'still-uploading'
	| 'storage-unavailable'
	/** Claimed and taken out of its post, but the bytes stayed; the hourly sweep retries. */
	| 'deletion-failed';

/**
 * Lets administrators see how much of the image quota is used and delete stored images to free it.
 * Nothing here runs on its own: published images are deleted only when an administrator asks.
 */
export class ImageAdministrationService {
	private static readonly PAGE_SIZE = 50;

	constructor(
		private readonly images: ImageRepository,
		private readonly imageDeletion: ImageService,
		private readonly posts: PostRepository,
		private readonly replies: ReplyRepository
	) {}

	async listStoredImages(
		{ filter, after }: StoredImageListQuery,
		actor: ApplicationUser | null
	): Promise<StoredImageListResponse> {
		AccessPolicy.requireAdministrator(actor);
		const pageSize = ImageAdministrationService.PAGE_SIZE;
		const [usedBytes, summaries] = await Promise.all([
			this.images.findUsedBytes(),
			this.images.findStoredPage({
				isUnattachedOnly: filter === 'unattached',
				afterId: after ? new ObjectId(after) : null,
				limit: pageSize + 1
			})
		]);
		const page = summaries.slice(0, pageSize);
		const hasMore = summaries.length > pageSize;
		return {
			usedBytes,
			limitBytes: IMAGE_STORAGE_LIMIT_BYTES,
			images: page.map(ImageAdministrationService.toResponse),
			nextCursor: hasMore ? (page.at(-1)?._id.toHexString() ?? null) : null
		};
	}

	/**
	 * Takes the image out of its post or reply and claims it in one transaction, so it stops loading at
	 * once, then deletes its bytes and record, which frees its quota.
	 */
	async deleteStoredImage(
		imageId: string,
		actor: ApplicationUser | null
	): Promise<StoredImageDeletionResult> {
		AccessPolicy.requireAdministrator(actor);
		const parsedImageId = imageIdSchema.safeParse(imageId);
		if (!parsedImageId.success) return 'not-found';
		if (!this.imageDeletion.isStorageConfigured) return 'storage-unavailable';
		const imageObjectId = new ObjectId(parsedImageId.data);

		const isClaimed = await mongoClientProvider.runInTransaction(async (session) => {
			const claimed = await this.images.claimStoredForDeletion(imageObjectId, session);
			if (!claimed) return false;
			if (claimed.state === 'attached' && claimed.postId) {
				await (claimed.replyId
					? this.replies.removeImage(claimed.replyId, imageObjectId, session)
					: this.posts.removeImage(claimed.postId, imageObjectId, session));
			}
			return true;
		});
		if (!isClaimed) {
			return (await this.images.findState(imageObjectId)) === 'uploading'
				? 'still-uploading'
				: 'not-found';
		}

		await this.imageDeletion.deleteReleasedImages([{ imageId: imageObjectId }]);
		return (await this.images.findState(imageObjectId)) === null ? 'deleted' : 'deletion-failed';
	}

	private static toResponse(summary: StoredImageSummary): StoredImageResponse {
		const { post } = summary;
		return {
			id: summary._id.toHexString(),
			state: summary.state,
			byteSize: summary.byteSize,
			width: summary.width,
			height: summary.height,
			uploader: summary.uploader,
			attachedTo: post
				? {
						courseId: post.courseId.toHexString(),
						courseCode: post.courseCode,
						postId: post._id.toHexString(),
						postKind: post.kind,
						postTitle: post.title,
						postState: post.state ?? 'published',
						replyId: summary.replyId?.toHexString() ?? null
					}
				: null,
			createdAt: summary.createdAt.toISOString()
		};
	}
}

export const imageAdministrationService = new ImageAdministrationService(
	imageRepository,
	imageService,
	postRepository,
	replyRepository
);

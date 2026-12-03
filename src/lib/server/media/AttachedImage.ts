import type { ObjectId } from 'mongodb';
import type { AttachedImageResponse } from '#lib/contracts/ImageContract.ts';

/**
 * An attached image's display details, kept on its post or reply so a thread renders without
 * another read.
 */
export interface AttachedImage {
	imageId: ObjectId;
	altText: string;
	width: number;
	height: number;
}

export class AttachedImageMapper {
	static toResponses(images: readonly AttachedImage[] | undefined): AttachedImageResponse[] {
		return (images ?? []).map((image) => ({
			id: image.imageId.toHexString(),
			altText: image.altText,
			width: image.width,
			height: image.height
		}));
	}
}

/** Thrown inside a transaction to abort it when an image can't be claimed. */
export class ImageUnavailableError extends Error {}

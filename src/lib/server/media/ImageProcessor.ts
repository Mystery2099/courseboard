import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';
import {
	IMAGE_UPLOAD_MAX_BYTES,
	STORED_IMAGE_MAX_BYTES,
	STORED_IMAGE_MIME_TYPE
} from '#lib/contracts/ImageContract.ts';

/** Larger images are rejected before decoding, so a small file can't expand into a huge bitmap. */
const MAX_INPUT_PIXELS = 24_000_000;
/** The longest side of a stored image. Screenshots stay readable at this size. */
const MAX_STORED_EDGE_PIXELS = 2048;
const WEBP_QUALITY = 82;
const ACCEPTED_INPUT_MIME_TYPES: ReadonlySet<string> = new Set([
	'image/jpeg',
	'image/png',
	'image/webp'
]);

// Render's free instance has a fraction of one CPU and 512 MB of memory.
sharp.concurrency(1);
sharp.cache(false);

export interface ProcessedImage {
	data: Buffer;
	mimeType: typeof STORED_IMAGE_MIME_TYPE;
	width: number;
	height: number;
}

export type ImageProcessingResult =
	| { kind: 'processed'; image: ProcessedImage }
	| { kind: 'unsupported-type' }
	| { kind: 'too-large' }
	| { kind: 'unreadable' };

/**
 * Re-encodes an upload as WebP: oriented upright, shrunk to fit without cropping, and without the
 * original's metadata. The type comes from the file's bytes, never from the browser's claim.
 */
export class ImageProcessor {
	static async process(upload: Buffer): Promise<ImageProcessingResult> {
		if (upload.byteLength > IMAGE_UPLOAD_MAX_BYTES) return { kind: 'too-large' };
		const detectedType = await fileTypeFromBuffer(upload);
		if (!detectedType || !ACCEPTED_INPUT_MIME_TYPES.has(detectedType.mime)) {
			return { kind: 'unsupported-type' };
		}
		try {
			const { data, info } = await sharp(upload, {
				limitInputPixels: MAX_INPUT_PIXELS,
				// An animated WebP keeps only its first frame.
				animated: false
			})
				.rotate()
				.resize({
					width: MAX_STORED_EDGE_PIXELS,
					height: MAX_STORED_EDGE_PIXELS,
					fit: 'inside',
					withoutEnlargement: true
				})
				.webp({ quality: WEBP_QUALITY })
				.toBuffer({ resolveWithObject: true });
			if (data.byteLength > STORED_IMAGE_MAX_BYTES) return { kind: 'too-large' };
			return {
				kind: 'processed',
				image: { data, mimeType: STORED_IMAGE_MIME_TYPE, width: info.width, height: info.height }
			};
		} catch {
			// Corrupt files and images over the pixel limit both fail to decode.
			return { kind: 'unreadable' };
		}
	}
}

import {
	DeleteObjectCommand,
	GetObjectCommand,
	NoSuchKey,
	PutObjectCommand,
	S3Client
} from '@aws-sdk/client-s3';
import {
	R2_ACCESS_KEY_ID,
	R2_ACCOUNT_ID,
	R2_BUCKET_NAME,
	R2_SECRET_ACCESS_KEY
} from '$app/env/private';

/** Where image bytes are kept. The application checks access before every read. */
export interface ImageObjectStore {
	put(objectKey: string, data: Buffer, contentType: string): Promise<void>;
	/** Null when no object has that key. */
	get(objectKey: string): Promise<ReadableStream<Uint8Array> | null>;
	/** Succeeds when the object is already gone. */
	delete(objectKey: string): Promise<void>;
}

/** A private Cloudflare R2 bucket, reached through its S3-compatible API. */
export class R2ImageObjectStore implements ImageObjectStore {
	constructor(
		private readonly client: S3Client,
		private readonly bucketName: string
	) {}

	async put(objectKey: string, data: Buffer, contentType: string): Promise<void> {
		await this.client.send(
			new PutObjectCommand({
				Bucket: this.bucketName,
				Key: objectKey,
				Body: data,
				ContentType: contentType
			})
		);
	}

	async get(objectKey: string): Promise<ReadableStream<Uint8Array> | null> {
		try {
			const object = await this.client.send(
				new GetObjectCommand({ Bucket: this.bucketName, Key: objectKey })
			);
			return object.Body?.transformToWebStream() ?? null;
		} catch (cause) {
			if (cause instanceof NoSuchKey) return null;
			throw cause;
		}
	}

	async delete(objectKey: string): Promise<void> {
		await this.client.send(new DeleteObjectCommand({ Bucket: this.bucketName, Key: objectKey }));
	}

	/**
	 * Null unless every R2 variable is set; uploads are then turned off. A partial setup only logs,
	 * since posts and replies load this store and must keep working without images.
	 */
	static fromEnvironment(): R2ImageObjectStore | null {
		const settings = [R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME];
		if (settings.every((setting) => !setting)) return null;
		if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET_NAME) {
			console.error('Image uploads are off: set every R2 variable, or none of them.');
			return null;
		}
		const client = new S3Client({
			region: 'auto',
			endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
			credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
			// A stalled call would hold the upload queue, so a silent connection fails instead.
			requestHandler: {
				connectionTimeout: 5_000,
				requestTimeout: 30_000,
				// Without this the SDK only logs the timeout and keeps waiting.
				throwOnRequestTimeout: true
			}
		});
		return new R2ImageObjectStore(client, R2_BUCKET_NAME);
	}
}

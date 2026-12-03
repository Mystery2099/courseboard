import { ImageApiClient } from '#lib/client/content/ImageApiClient.ts';
import { POST_IMAGE_LIMIT, type PostImageAttachment } from '#lib/contracts/ImageContract.ts';

export type ComposerImageStatus = 'uploading' | 'uploaded' | 'failed';

/** One image chosen in the composer, uploaded as soon as it is picked. */
export class ComposerImage {
	readonly localId = crypto.randomUUID();
	status = $state<ComposerImageStatus>('uploading');
	altText = $state('');
	/** A data URL, since the Content Security Policy doesn't allow blob URLs for images. */
	previewUrl = $state<string | null>(null);
	failure = $state<unknown>(null);
	/** Resolves when the latest upload attempt finishes, whether it worked or not. */
	settled: Promise<void> = Promise.resolve();
	private imageId: string | null = null;

	constructor(private readonly file: File) {
		const reader = new FileReader();
		reader.onload = () => (this.previewUrl = reader.result as string);
		reader.readAsDataURL(file);
	}

	upload(): Promise<void> {
		this.settled = this.attemptUpload();
		return this.settled;
	}

	private async attemptUpload(): Promise<void> {
		this.status = 'uploading';
		this.failure = null;
		try {
			this.imageId = (await ImageApiClient.upload(this.file)).id;
			this.status = 'uploaded';
		} catch (cause) {
			this.failure = cause;
			this.status = 'failed';
		}
	}

	toAttachment(): PostImageAttachment | null {
		return this.imageId ? { imageId: this.imageId, altText: this.altText } : null;
	}
}

/**
 * The images of a post being written. They aren't saved with the text draft: an upload nobody
 * publishes is deleted by the server after a day.
 */
export class ComposerImageUploads {
	images = $state<ComposerImage[]>([]);

	get canAddMore(): boolean {
		return this.images.length < POST_IMAGE_LIMIT;
	}

	get hasFailures(): boolean {
		return this.images.some((image) => image.status === 'failed');
	}

	/** Waits for uploads still running, so publishing can follow without a second click. */
	async settle(): Promise<void> {
		await Promise.all(this.images.map((image) => image.settled));
	}

	/** Adds the image files from a paste or drop and returns whether there were any. */
	addFromTransfer(transfer: DataTransfer | null): boolean {
		const imageFiles = [...(transfer?.files ?? [])].filter((file) =>
			file.type.startsWith('image/')
		);
		this.add(imageFiles);
		return imageFiles.length > 0;
	}

	add(files: Iterable<File>): void {
		for (const file of files) {
			if (!this.canAddMore) return;
			const image = new ComposerImage(file);
			this.images.push(image);
			void image.upload();
		}
	}

	remove(image: ComposerImage): void {
		this.images = this.images.filter((candidate) => candidate !== image);
	}

	clear(): void {
		this.images = [];
	}

	toAttachments(): PostImageAttachment[] {
		return this.images.flatMap((image) => image.toAttachment() ?? []);
	}
}

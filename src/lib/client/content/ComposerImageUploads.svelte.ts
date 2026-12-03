import { untrack } from 'svelte';
import { ApiRequestError } from '#lib/client/ApiRequest.ts';
import type { AccountLocalData } from '#lib/client/AccountLocalData.ts';
import { describeValidationIssue } from '#lib/client/ErrorPresentation.ts';
import { ImageApiClient } from '#lib/client/content/ImageApiClient.ts';
import {
	IMAGE_ATTACHMENT_LIMIT,
	IMAGE_UPLOAD_MAX_BYTES,
	imageAltTextSchema,
	type ImageAttachment
} from '#lib/contracts/ImageContract.ts';

export type ComposerImageStatus = 'uploading' | 'uploaded' | 'failed';

/** One image chosen in a composer, uploaded as soon as it is picked. */
export class ComposerImage {
	readonly localId = crypto.randomUUID();
	status = $state<ComposerImageStatus>('uploading');
	altText = $state('');
	altTextError = $state<string | null>(null);
	/** A data URL, since the Content Security Policy doesn't allow blob URLs for images. */
	previewUrl = $state<string | null>(null);
	failure = $state<unknown>(null);
	/** Resolves when the latest upload attempt finishes, whether it worked or not. */
	settled: Promise<void> = Promise.resolve();
	private imageId: string | null = null;

	constructor(private readonly file: File) {
		// A file over the limit is refused here, before it is read into memory or sent.
		if (this.isTooLarge) return;
		const reader = new FileReader();
		reader.onload = () => (this.previewUrl = reader.result as string);
		reader.readAsDataURL(file);
	}

	upload(): Promise<void> {
		this.settled = this.attemptUpload();
		return this.settled;
	}

	/** Sets `altTextError` and returns whether the description can be sent. */
	checkAltText(): boolean {
		const parsed = imageAltTextSchema.safeParse(this.altText);
		this.altTextError = parsed.success ? null : describeValidationIssue(parsed.error.issues[0]);
		return parsed.success;
	}

	toAttachment(): ImageAttachment | null {
		return this.imageId ? { imageId: this.imageId, altText: this.altText.trim() } : null;
	}

	/** A file over the upload limit fails the same way every time. */
	get isTooLarge(): boolean {
		return this.file.size > IMAGE_UPLOAD_MAX_BYTES;
	}

	private async attemptUpload(): Promise<void> {
		if (this.isTooLarge) {
			this.failure = new ApiRequestError(413, 'image-too-large', 'This image is too large.');
			this.status = 'failed';
			return;
		}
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
}

/**
 * The images of a post or reply being written. They aren't saved with the text draft: an upload
 * nobody sends is deleted by the server after a day. While sending waits for uploads, the images
 * can't change until the send finishes, so what is sent is what was on screen when Send was
 * pressed. An image still uploading can be removed, so a stalled upload never holds the send.
 */
export class ComposerImageUploads {
	images = $state<ComposerImage[]>([]);
	isSending = $state(false);
	/** Set when the last pick, paste, or drop had more images than room left. */
	skippedOverLimit = $state(false);
	/** Set when sending stopped on a failed upload, until that upload is retried or removed. */
	private wasStoppedByFailure = $state(false);
	private sendAttempt = 0;
	private notifyRemoval: () => void = () => undefined;

	get canAddMore(): boolean {
		return !this.isSending && this.images.length < IMAGE_ATTACHMENT_LIMIT;
	}

	get hasFailures(): boolean {
		return this.images.some((image) => image.status === 'failed');
	}

	get showsFailureNotice(): boolean {
		return this.wasStoppedByFailure && this.hasFailures;
	}

	/**
	 * Adds a pasted image, unless formatted text is being pasted into a field: a spreadsheet's cells
	 * also arrive as a picture. A file copied in a file manager carries only its name as text, so it
	 * still counts as an image.
	 */
	addFromPaste(event: ClipboardEvent): void {
		const target = event.target;
		const isTextField = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
		const types = event.clipboardData?.types ?? [];
		const isFormattedText =
			types.includes('text/plain') && (types.includes('text/html') || types.includes('text/rtf'));
		if (isTextField && isFormattedText) return;
		if (this.addFromTransfer(event.clipboardData)) event.preventDefault();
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
		if (this.isSending) return;
		this.skippedOverLimit = false;
		for (const file of files) {
			if (!this.canAddMore) {
				this.skippedOverLimit = true;
				return;
			}
			const image = new ComposerImage(file);
			this.images.push(image);
			void image.upload();
		}
	}

	canRemove(image: ComposerImage): boolean {
		return !this.isSending || image.status !== 'uploaded';
	}

	remove(image: ComposerImage): void {
		if (!this.canRemove(image)) return;
		this.images = this.images.filter((candidate) => candidate !== image);
		this.skippedOverLimit = false;
		this.notifyRemoval();
	}

	clear(): void {
		this.cancelWaiting();
		this.images = [];
		this.skippedOverLimit = false;
	}

	/** Checks every description, showing what is wrong, and returns whether all can be sent. */
	checkAltText(): boolean {
		return this.images.map((image) => image.checkAltText()).every(Boolean);
	}

	/**
	 * Waits for uploads still running, so sending can follow without a second press. Null when an
	 * upload failed or the wait was cancelled, such as by closing the composer. Otherwise the images
	 * stay locked until `clear` after a successful send, or `cancelWaiting` after a failed one.
	 */
	async waitForAttachments(): Promise<ImageAttachment[] | null> {
		const attempt = ++this.sendAttempt;
		this.isSending = true;
		this.wasStoppedByFailure = false;
		for (;;) {
			const uploading = this.images.filter((image) => image.status === 'uploading');
			if (uploading.length === 0) break;
			const removal = new Promise<void>((resolve) => (this.notifyRemoval = resolve));
			await Promise.race([Promise.all(uploading.map((image) => image.settled)), removal]);
			if (attempt !== this.sendAttempt) return null;
		}
		if (attempt !== this.sendAttempt) return null;
		if (this.hasFailures) {
			this.isSending = false;
			this.wasStoppedByFailure = true;
			return null;
		}
		return this.images.flatMap((image) => image.toAttachment() ?? []);
	}

	/** Ends a wait at once, so its caller settles before anyone can send again. */
	cancelWaiting(): void {
		this.sendAttempt++;
		this.isSending = false;
		this.notifyRemoval();
	}
}

/**
 * Clears the images when the signed-in account changes, so nobody sends another account's uploads.
 * Uploads live as long as their composer, which can outlast a sign-out or switch. Call it while the
 * component is being set up.
 */
export function clearImagesOnAccountChange(
	accountLocalData: AccountLocalData,
	...uploadLists: ComposerImageUploads[]
): void {
	let imagesAccountId = untrack(() => accountLocalData.currentAccountId);
	$effect.pre(() => {
		const accountId = accountLocalData.currentAccountId;
		if (accountId === imagesAccountId) return;
		imagesAccountId = accountId;
		for (const uploads of uploadLists) uploads.clear();
	});
}

import { describeValidationIssue, focusFirstInvalidField } from '#lib/client/ErrorPresentation.ts';
import type { ImageAttachment } from '#lib/contracts/ImageContract.ts';
import { createReplySchema } from '#lib/contracts/PostContract.ts';
import type { ComposerDraft } from './ComposerDrafts.svelte.ts';
import type { ComposerImageUploads } from './ComposerImageUploads.svelte.ts';

export type ReplySubmissionResult =
	| { kind: 'sent' }
	| { kind: 'invalid-body'; errorMessage: string }
	| { kind: 'invalid-images' }
	/** Uploads are still running from an earlier press, one failed, or the wait was cancelled. */
	| { kind: 'not-sent' };

/**
 * Checks a reply's text and image descriptions, waits for its uploads, then hands it to `send`.
 * The text is taken when Send is pressed, so anything typed while uploads finish stays in the draft.
 */
export async function submitReply(
	draft: ComposerDraft,
	uploads: ComposerImageUploads,
	send: (bodyMarkdown: string, images: ImageAttachment[]) => void
): Promise<ReplySubmissionResult> {
	if (uploads.isSending) return { kind: 'not-sent' };
	const submittedText = draft.bodyMarkdown;
	const parsedBody = createReplySchema.shape.bodyMarkdown.safeParse(submittedText);
	const isAltTextValid = uploads.checkAltText();
	if (!parsedBody.success) {
		return {
			kind: 'invalid-body',
			errorMessage: describeValidationIssue(parsedBody.error.issues[0])
		};
	}
	if (!isAltTextValid) return { kind: 'invalid-images' };
	const images = await uploads.waitForAttachments();
	if (!images) return { kind: 'not-sent' };
	draft.clearIfUnchanged({ title: '', bodyMarkdown: submittedText });
	uploads.clear();
	send(parsedBody.data, images);
	return { kind: 'sent' };
}

/** Moves focus to what kept the reply from sending: its text, or the first image with a problem. */
export function focusReplySubmissionProblem(
	result: ReplySubmissionResult,
	bodyField: HTMLTextAreaElement | null | undefined,
	form: HTMLFormElement
): void {
	if (result.kind === 'invalid-body') bodyField?.focus();
	if (result.kind === 'invalid-images') void focusFirstInvalidField(form);
}

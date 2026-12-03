<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { REPLY_BODY_MAX_LENGTH } from '#lib/contracts/PostContract.ts';
	import { submitFormOnShortcut } from '#lib/client/hotkeys/FormSubmitShortcut.ts';
	import { formatMarkdownOnShortcut } from '#lib/client/hotkeys/MarkdownFormattingShortcuts.ts';
	import type { ComposerDraft } from '#lib/client/content/ComposerDrafts.svelte.ts';
	import { submitReply } from '#lib/client/content/ReplySubmission.ts';
	import type { ComposerImageUploads } from '#lib/client/content/ComposerImageUploads.svelte.ts';
	import { acceptPastedAndDroppedImages } from '#lib/client/content/ComposerImageTransfer.ts';
	import { focusFirstInvalidField } from '#lib/client/ErrorPresentation.ts';
	import type { ImageAttachment } from '#lib/contracts/ImageContract.ts';
	import ImagePlus from 'lucide-svelte/icons/image-plus';
	import ComposerImagePicker from './ComposerImagePicker.svelte';
	import MarkdownFormattingHelp from './MarkdownFormattingHelp.svelte';
	import MentionSuggestions from './MentionSuggestions.svelte';

	let {
		label,
		draft,
		imageUploads,
		onSubmit,
		onCancel
	}: {
		label: string;
		draft: ComposerDraft;
		/** Owned by the thread, so the phone bar writing the same reply shows and sends the same images. */
		imageUploads: ComposerImageUploads;
		onSubmit: (bodyMarkdown: string, images: ImageAttachment[]) => void;
		onCancel?: () => void;
	} = $props();

	const fieldId = $props.id();
	const helpId = `${fieldId}-help`;
	const errorId = `${fieldId}-error`;
	let errorMessage = $state<string | null>(null);
	let bodyField = $state<HTMLTextAreaElement | null>(null);
	let imagePicker = $state<ReturnType<typeof ComposerImagePicker> | null>(null);

	/** Set while a send from this composer waits for its uploads. */
	let isWaitingForUploads = false;

	// A reply this composer sent that is still waiting for its uploads isn't sent once it closes.
	$effect(() => {
		const uploads = imageUploads;
		return () => {
			if (isWaitingForUploads) uploads.cancelWaiting();
		};
	});

	export function focus() {
		bodyField?.focus();
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const form = event.currentTarget as HTMLFormElement;
		// A shortcut pressed again during a send is ignored, so it can't clear that send's flag.
		if (imageUploads.isSending) return;
		isWaitingForUploads = true;
		const result = await submitReply(draft, imageUploads, onSubmit).finally(
			() => (isWaitingForUploads = false)
		);
		errorMessage = result.kind === 'invalid-body' ? result.errorMessage : null;
		if (result.kind === 'invalid-body') bodyField?.focus();
		if (result.kind === 'invalid-images') void focusFirstInvalidField(form);
	}
</script>

<form
	class="flex flex-col gap-2 rounded-card outline-offset-4 data-dragging-files:outline-2 data-dragging-files:outline-primary data-dragging-files:outline-dashed"
	onsubmit={submit}
	novalidate
	{@attach submitFormOnShortcut}
	{@attach acceptPastedAndDroppedImages(imageUploads)}
>
	<div class="relative">
		<label class="flex flex-col gap-1">
			<span class="text-sm font-semibold">{label}</span>
			<textarea
				{@attach formatMarkdownOnShortcut}
				bind:this={bodyField}
				class="min-h-24 rounded-field px-4 py-3 text-base"
				bind:value={draft.bodyMarkdown}
				maxlength={REPLY_BODY_MAX_LENGTH}
				aria-invalid={errorMessage ? 'true' : undefined}
				aria-describedby={errorMessage ? `${helpId} ${errorId}` : helpId}></textarea>
		</label>
		<MentionSuggestions field={bodyField} />
	</div>
	<MarkdownFormattingHelp id={helpId} allowsMentions />
	{#if errorMessage}
		<p id={errorId} class="text-sm text-error" role="alert">{errorMessage}</p>
	{/if}
	<ComposerImagePicker bind:this={imagePicker} uploads={imageUploads} compact />
	<div class="flex flex-wrap gap-2">
		<Button variant="filled" type="submit" disabled={imageUploads.isSending}
			>{imageUploads.isSending ? m.composer_image_uploading() : m.common_reply()}</Button
		>
		{#if onCancel}
			<Button variant="outlined" onclick={onCancel}>{m.common_cancel()}</Button>
		{/if}
		{#if imageUploads.canAddMore}
			<Button variant="text" onclick={() => imagePicker?.chooseFiles()}
				><ImagePlus size={18} aria-hidden="true" /> {m.composer_add_image()}</Button
			>
		{/if}
	</div>
</form>

<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createMutation } from '@tanstack/svelte-query';
	import { untrack } from 'svelte';
	import MentionSuggestions from './MentionSuggestions.svelte';
	import ComposerImagePicker from './ComposerImagePicker.svelte';
	import { ComposerImageUploads } from '#lib/client/content/ComposerImageUploads.svelte.ts';
	import {
		ComposerDraftTarget,
		type ComposerDraft,
		type ComposerDraftText
	} from '#lib/client/content/ComposerDrafts.svelte.ts';
	import { ReplyElement } from '#lib/client/content/ReplyElement.ts';
	import { getAccountLocalData } from '#lib/client/AccountLocalData.ts';
	import { onAccountChange } from '#lib/client/AccountChange.svelte.ts';
	import { acceptPastedAndDroppedImages } from '#lib/client/content/ComposerImageTransfer.ts';
	import { submitFormOnShortcut } from '#lib/client/hotkeys/FormSubmitShortcut.ts';
	import { formatMarkdownOnShortcut } from '#lib/client/hotkeys/MarkdownFormattingShortcuts.ts';
	import { focusOnMount } from '#lib/client/focus/FocusOnMount.ts';
	import {
		describeFieldIssues,
		describeRequestFailure,
		focusFirstInvalidField
	} from '#lib/client/ErrorPresentation.ts';
	import {
		REPLY_BODY_MAX_LENGTH,
		updateReplySchema,
		type ReplyResponse,
		type UpdateReplyRequest
	} from '#lib/contracts/PostContract.ts';

	let {
		reply,
		onSave,
		onClose
	}: {
		reply: ReplyResponse;
		onSave: (request: UpdateReplyRequest) => Promise<ReplyResponse>;
		/** Called after saving or cancelling. Unsaved text stays in the reply's draft. */
		onClose: () => void;
	} = $props();

	const formId = $props.id();
	const accountLocalData = getAccountLocalData();
	const replyId = untrack(() => reply.id);
	const draft = $derived(
		accountLocalData.composerDrafts.open(ComposerDraftTarget.replyEdit(replyId))
	);
	const imageUploads = new ComposerImageUploads();
	let fieldError = $state<string | undefined>(undefined);
	let bodyField = $state<HTMLTextAreaElement | null>(null);

	untrack(() => {
		draft.startEditing({ title: '', bodyMarkdown: reply.bodyMarkdown });
		imageUploads.startFrom(reply.images);
	});
	// Another account never saves an edit this one started.
	onAccountChange(accountLocalData, () => {
		imageUploads.clear();
		onClose();
	});
	// A save that finishes after this editor closed leaves a newer one for the same reply alone.
	let isOpen = true;
	$effect(() => () => {
		isOpen = false;
		imageUploads.cancelWaiting();
	});

	interface SaveRequest {
		request: UpdateReplyRequest;
		submittedDraft: ComposerDraft;
		submittedText: ComposerDraftText;
	}

	const saveMutation = createMutation(() => ({
		mutationFn: async ({ request, submittedDraft, submittedText }: SaveRequest) => {
			const savedReply = await onSave(request);
			submittedDraft.markSaved(submittedText);
			return savedReply;
		},
		onSuccess: () => {
			if (!isOpen) return;
			imageUploads.clear();
			onClose();
		},
		// The images unlock for another try.
		onError: () => imageUploads.cancelWaiting()
	}));

	const isSubmitting = $derived(saveMutation.isPending || imageUploads.isSending);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (isSubmitting) return;
		const form = event.currentTarget as HTMLFormElement;
		const submittedDraft = draft;
		const submittedText = { title: '', bodyMarkdown: draft.bodyMarkdown };
		const textCheck = updateReplySchema.safeParse({ bodyMarkdown: submittedText.bodyMarkdown });
		const isAltTextValid = imageUploads.checkAltText();
		fieldError = textCheck.success ? undefined : describeFieldIssues(textCheck.error).bodyMarkdown;
		if (!textCheck.success || !isAltTextValid) {
			void focusFirstInvalidField(form);
			return;
		}
		const images = await imageUploads.waitForAttachments();
		if (!images) return;
		saveMutation.mutate({
			request: { bodyMarkdown: textCheck.data.bodyMarkdown, images },
			submittedDraft,
			submittedText
		});
	}
</script>

<form
	id={formId}
	class="flex flex-col gap-3 rounded-card outline-offset-8 data-dragging-files:outline-2 data-dragging-files:outline-primary data-dragging-files:outline-dashed"
	onsubmit={submit}
	novalidate
	{@attach submitFormOnShortcut}
	{@attach acceptPastedAndDroppedImages(imageUploads)}
>
	<div class="relative">
		<label class="flex flex-col gap-1">
			<span class="text-sm font-semibold">{m.thread_reply_editor_label()}</span>
			<textarea
				{@attach formatMarkdownOnShortcut}
				{@attach focusOnMount()}
				id={ReplyElement.editorFieldId(replyId)}
				bind:this={bodyField}
				class="min-h-32 rounded-field px-4 py-3 text-base"
				bind:value={draft.bodyMarkdown}
				maxlength={REPLY_BODY_MAX_LENGTH}
				aria-invalid={fieldError ? 'true' : undefined}
				aria-describedby={fieldError ? `${formId}-body-error` : undefined}></textarea>
			{#if fieldError}
				<span id="{formId}-body-error" class="text-sm text-error" role="alert">{fieldError}</span>
			{/if}
		</label>
		<MentionSuggestions field={bodyField} />
	</div>
	<ComposerImagePicker uploads={imageUploads} />
	{#if saveMutation.error}
		<p class="text-sm text-error" role="alert">
			{describeRequestFailure(saveMutation.error, m.thread_reply_save_failed)}
		</p>
	{/if}
	<div class="flex flex-wrap gap-2">
		<Button variant="filled" size="compact" type="submit" disabled={isSubmitting}
			>{isSubmitting ? m.common_saving() : m.common_save_changes()}</Button
		>
		<Button variant="outlined" size="compact" disabled={saveMutation.isPending} onclick={onClose}
			>{m.common_cancel()}</Button
		>
	</div>
</form>

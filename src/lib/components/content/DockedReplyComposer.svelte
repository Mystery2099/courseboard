<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import ArrowUp from 'lucide-svelte/icons/arrow-up';
	import CaseSensitive from 'lucide-svelte/icons/case-sensitive';
	import CornerUpLeft from 'lucide-svelte/icons/corner-up-left';
	import ImagePlus from 'lucide-svelte/icons/image-plus';
	import X from 'lucide-svelte/icons/x';
	import { REPLY_BODY_MAX_LENGTH } from '#lib/contracts/PostContract.ts';
	import { submitFormOnShortcut } from '#lib/client/hotkeys/FormSubmitShortcut.ts';
	import { formatMarkdownOnShortcut } from '#lib/client/hotkeys/MarkdownFormattingShortcuts.ts';
	import { stayAboveOnScreenKeyboard } from '#lib/client/navigation/OnScreenKeyboardInset.ts';
	import { getPhoneDock } from '#lib/client/navigation/PhoneDock.svelte.ts';
	import type { ComposerDraft } from '#lib/client/content/ComposerDrafts.svelte.ts';
	import { submitReply } from '#lib/client/content/ReplySubmission.ts';
	import type { ComposerImageUploads } from '#lib/client/content/ComposerImageUploads.svelte.ts';
	import { acceptPastedAndDroppedImages } from '#lib/client/content/ComposerImageTransfer.ts';
	import { focusFirstInvalidField } from '#lib/client/ErrorPresentation.ts';
	import type { ImageAttachment } from '#lib/contracts/ImageContract.ts';
	import ComposerImagePicker from './ComposerImagePicker.svelte';
	import MentionSuggestions from './MentionSuggestions.svelte';

	const MAXIMUM_FIELD_HEIGHT_PX = 128;
	/** Share of the visible height the field may take, so the bar fits above a landscape keyboard. */
	const MAXIMUM_FIELD_HEIGHT_SHARE = 0.25;

	let {
		replyTargetName,
		draft,
		imageUploads,
		onSubmit,
		onClearReplyTarget,
		onShowReplyTarget
	}: {
		/** Whose reply is being answered, or null for a reply to the thread itself. */
		replyTargetName: string | null;
		/** The draft for whichever reply the bar is writing, so changing target swaps the text. */
		draft: ComposerDraft;
		/** The images for that same reply, shared with the desktop composer writing it. */
		imageUploads: ComposerImageUploads;
		onSubmit: (bodyMarkdown: string, images: ImageAttachment[]) => void;
		onClearReplyTarget: () => void;
		/** Shows the reply being answered, moving focus to it unless the field should keep it. */
		onShowReplyTarget: (moveFocus: boolean) => void;
	} = $props();

	const fieldId = $props.id();
	const helpId = `${fieldId}-help`;
	const errorId = `${fieldId}-error`;
	let errorMessage = $state<string | null>(null);
	let isFormattingHelpOpen = $state(false);
	let bodyField = $state<HTMLTextAreaElement | null>(null);
	let imagePicker = $state<ReturnType<typeof ComposerImagePicker> | null>(null);
	let barHeight = $state(64);
	/** Set while a send from this bar waits for its uploads. */
	let isWaitingForUploads = false;
	/** Whether the last Send click came from a pointer; keyboard clicks have no click count. */
	let wasSendClickedByPointer = false;
	const fieldLabel = $derived(
		replyTargetName ? m.thread_reply_to({ name: replyTargetName }) : m.thread_your_reply()
	);

	const phoneDock = getPhoneDock();
	$effect(() => phoneDock.replaceWithReplyBar());

	/** Focuses the field. Called from a tap, so phones open the keyboard right away. */
	export function focus() {
		bodyField?.focus();
	}

	/** Grows with each line typed, like a messaging app, until it scrolls inside its own frame. */
	function fitFieldHeight() {
		if (!bodyField) return;
		const visibleHeight = window.visualViewport?.height ?? window.innerHeight;
		const maximumHeight = Math.min(
			MAXIMUM_FIELD_HEIGHT_PX,
			visibleHeight * MAXIMUM_FIELD_HEIGHT_SHARE
		);
		bodyField.style.height = 'auto';
		bodyField.style.height = `${Math.min(bodyField.scrollHeight, maximumHeight)}px`;
		bodyField.style.overflowY = bodyField.scrollHeight > maximumHeight ? 'auto' : 'hidden';
	}

	$effect(() => {
		void draft.bodyMarkdown;
		fitFieldHeight();
	});

	// An error about one reply's text doesn't apply once the bar switches to another's, and a reply
	// this bar sent that is still waiting for its uploads isn't sent to a different target. A send
	// from the desktop composer, which shares the images, is left alone.
	$effect.pre(() => {
		void draft;
		errorMessage = null;
		const uploads = imageUploads;
		return () => {
			if (isWaitingForUploads) uploads.cancelWaiting();
		};
	});

	// A keyboard opening or the phone turning changes the visible height, and with it the cap.
	$effect(() => {
		const viewport = window.visualViewport;
		if (!viewport) return;
		viewport.addEventListener('resize', fitFieldHeight, { passive: true });
		return () => viewport.removeEventListener('resize', fitFieldHeight);
	});

	// Scrolling stops short of the bar, whatever its height, instead of the dock's.
	$effect(() => {
		const root = document.documentElement;
		root.style.setProperty('--docked-reply-composer-height', `${barHeight + 16}px`);
		return () => root.style.removeProperty('--docked-reply-composer-height');
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const form = event.currentTarget as HTMLFormElement;
		const isKeyboardSend = !wasSendClickedByPointer;
		wasSendClickedByPointer = false;
		// A shortcut pressed again during a send is ignored, so it can't clear that send's flag.
		if (imageUploads.isSending) return;
		isWaitingForUploads = true;
		const result = await submitReply(draft, imageUploads, onSubmit).finally(
			() => (isWaitingForUploads = false)
		);
		errorMessage = result.kind === 'invalid-body' ? result.errorMessage : null;
		if (result.kind === 'invalid-body') bodyField?.focus();
		if (result.kind === 'invalid-images') void focusFirstInvalidField(form);
		if (result.kind !== 'sent') return;
		// Send pressed from a keyboard keeps focus; return it to the field. A tap leaves focus where
		// it was, so a phone keyboard the reader closed stays closed.
		if (isKeyboardSend && document.activeElement !== bodyField) {
			if (bodyField?.form?.contains(document.activeElement)) bodyField.focus();
		}
	}

	function clearReplyTarget(event: MouseEvent) {
		onClearReplyTarget();
		// The button leaves with the chip, so a keyboard press hands focus to the field. A tap keeps
		// the field's focus already, and leaves a closed phone keyboard closed.
		if (event.detail === 0) bodyField?.focus();
	}

	/** A tap while typing leaves focus, and the keyboard, in the field; otherwise focus goes to the reply. */
	function showReplyTarget() {
		onShowReplyTarget(document.activeElement !== bodyField);
	}

	/** Keeps focus, and so the keyboard, on the field when a bar button is tapped. */
	function keepFieldFocused(event: MouseEvent) {
		if (event.button === 0 && document.activeElement === bodyField) event.preventDefault();
	}
</script>

<!--
	Phones only: pinned to the bottom in place of the dock, as in messaging apps. The spacer keeps the
	end of the thread scrollable above the bar as the bar grows.
-->
<div class="desktop:hidden">
	<div
		aria-hidden="true"
		class="mt-6"
		style:height="calc({barHeight}px + var(--keyboard-inset, 0px))"
	></div>
	<form
		bind:offsetHeight={barHeight}
		class="fixed inset-x-0 bottom-[var(--keyboard-inset,0px)] z-30 border-t bg-surface px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] data-keyboard-open:pb-2"
		aria-label={fieldLabel}
		onsubmit={submit}
		novalidate
		{@attach submitFormOnShortcut}
		{@attach stayAboveOnScreenKeyboard}
		{@attach acceptPastedAndDroppedImages(imageUploads)}
	>
		<div class="relative mx-auto max-w-3xl">
			<MentionSuggestions field={bodyField} placement="above" />
			<p class="sr-only" aria-live="polite">
				{replyTargetName ? m.thread_replying_to({ name: replyTargetName }) : ''}
			</p>
			{#if replyTargetName}
				<div class="mb-1 flex items-center gap-2 text-sm text-on-surface-variant">
					<button
						type="button"
						class="flex min-h-11 min-w-0 items-center gap-2 rounded-full state-layer-primary ps-2 pe-3"
						aria-label={m.thread_show_reply_target({ name: replyTargetName })}
						onmousedown={keepFieldFocused}
						onclick={showReplyTarget}
					>
						<CornerUpLeft size={16} aria-hidden="true" class="shrink-0" />
						<span class="min-w-0 truncate">{m.thread_replying_to({ name: replyTargetName })}</span>
					</button>
					<Button
						variant="ghost"
						size="icon"
						class="ms-auto"
						aria-label={m.thread_stop_replying_to({ name: replyTargetName })}
						onmousedown={keepFieldFocused}
						onclick={clearReplyTarget}><X size={18} /></Button
					>
				</div>
			{/if}
			<p
				id={helpId}
				hidden={!isFormattingHelpOpen}
				class="mb-2 px-2 text-sm text-on-surface-variant"
			>
				{m.markdown_formatting_help_with_mentions()}
			</p>
			{#if errorMessage}
				<p id={errorId} class="mb-2 px-2 text-sm text-error" role="alert">{errorMessage}</p>
			{/if}
			<div class="max-h-[30vh] overflow-y-auto has-[fieldset]:mb-2">
				<ComposerImagePicker bind:this={imagePicker} uploads={imageUploads} compact />
			</div>
			<div class="flex items-end gap-1">
				<Button
					variant="ghost"
					size="icon"
					aria-label={m.markdown_formatting_help_toggle()}
					aria-expanded={isFormattingHelpOpen}
					aria-controls={helpId}
					onmousedown={keepFieldFocused}
					onclick={() => (isFormattingHelpOpen = !isFormattingHelpOpen)}
					><CaseSensitive size={22} /></Button
				>
				<Button
					variant="ghost"
					size="icon"
					aria-label={m.composer_add_image()}
					disabled={!imageUploads.canAddMore}
					onmousedown={keepFieldFocused}
					onclick={() => imagePicker?.chooseFiles()}><ImagePlus size={22} /></Button
				>
				<label for={fieldId} class="sr-only">{fieldLabel}</label>
				<textarea
					{@attach formatMarkdownOnShortcut}
					id={fieldId}
					bind:this={bodyField}
					bind:value={draft.bodyMarkdown}
					rows="1"
					placeholder={m.thread_reply_placeholder()}
					class="min-h-11 flex-1 resize-none rounded-[22px] bg-surface-container px-4 py-2.5 text-base"
					maxlength={REPLY_BODY_MAX_LENGTH}
					aria-invalid={errorMessage ? 'true' : undefined}
					aria-describedby={[isFormattingHelpOpen && helpId, errorMessage && errorId]
						.filter(Boolean)
						.join(' ') || undefined}></textarea>
				<Button
					variant="filled"
					size="icon"
					type="submit"
					disabled={imageUploads.isSending}
					aria-label={imageUploads.isSending ? m.composer_image_uploading() : m.thread_send_reply()}
					onmousedown={keepFieldFocused}
					onclick={(event) => (wasSendClickedByPointer = event.detail > 0)}
					><ArrowUp size={22} /></Button
				>
			</div>
		</div>
	</form>
</div>

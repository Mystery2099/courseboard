<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import CornerUpLeft from 'lucide-svelte/icons/corner-up-left';
	import ImagePlus from 'lucide-svelte/icons/image-plus';
	import SendHorizontal from 'lucide-svelte/icons/send-horizontal';
	import X from 'lucide-svelte/icons/x';
	import { onDestroy, untrack } from 'svelte';
	import { REPLY_BODY_MAX_LENGTH } from '#lib/contracts/PostContract.ts';
	import { submitFormOnShortcut } from '#lib/client/hotkeys/FormSubmitShortcut.ts';
	import { formatMarkdownOnShortcut } from '#lib/client/hotkeys/MarkdownFormattingShortcuts.ts';
	import { stayAboveOnScreenKeyboard } from '#lib/client/navigation/OnScreenKeyboardInset.ts';
	import { getPhoneDock } from '#lib/client/navigation/PhoneDock.svelte.ts';
	import { VisibleViewport } from '#lib/client/navigation/VisibleViewport.ts';
	import type { ComposerDraft } from '#lib/client/content/ComposerDrafts.svelte.ts';
	import { focusReplySubmissionProblem, submitReply } from '#lib/client/content/ReplySubmission.ts';
	import type { ComposerImageUploads } from '#lib/client/content/ComposerImageUploads.svelte.ts';
	import { acceptPastedAndDroppedImages } from '#lib/client/content/ComposerImageTransfer.ts';
	import type { ImageAttachment } from '#lib/contracts/ImageContract.ts';
	import ComposerImagePicker from './ComposerImagePicker.svelte';
	import MentionSuggestions from './MentionSuggestions.svelte';

	const MAXIMUM_FIELD_HEIGHT_PX = 128;
	/** Share of the visible height the field may take, so the bar fits above a landscape keyboard. */
	const MAXIMUM_FIELD_HEIGHT_SHARE = 0.25;

	let {
		replyTargetName,
		targetDeleted,
		draft,
		imageUploads,
		onSubmit,
		onClearReplyTarget,
		onShowReplyTarget
	}: {
		/** Whose reply is being answered, or null for a reply to the thread itself. */
		replyTargetName: string | null;
		targetDeleted: boolean;
		/** The draft for whichever reply the bar is writing, so changing target swaps the text. */
		draft: ComposerDraft;
		/** The images for that same reply. */
		imageUploads: ComposerImageUploads;
		/**
		 * Bound to the target the bar shows, and taken when Send is pressed, so a send keeps it.
		 * Returns whether the bar still showed that target when the reply went out.
		 */
		onSubmit: (bodyMarkdown: string, images: ImageAttachment[]) => boolean;
		onClearReplyTarget: () => void;
		/** Shows the reply being answered, moving focus to it unless the field should keep it. */
		onShowReplyTarget: (moveFocus: boolean) => void;
	} = $props();

	const fieldId = $props.id();
	const errorId = `${fieldId}-error`;
	let errorMessage = $state<string | null>(null);
	/** Replies the bar moved on from whose images then failed to upload, until it shows each again. */
	let unsentElsewhere = $state<
		{ draft: ComposerDraft; uploads: ComposerImageUploads; replyTargetName: string | null }[]
	>([]);
	// A reply sent after all, or whose images were cleared, as an account change does, is forgotten.
	$effect.pre(() => {
		if (unsentElsewhere.some((reply) => !reply.uploads.hasPendingSend)) {
			unsentElsewhere = unsentElsewhere.filter((reply) => reply.uploads.hasPendingSend);
		}
	});
	/** A failed upload retried while its reply waits elsewhere needs no notice. */
	const failedElsewhere = $derived(unsentElsewhere.filter((reply) => reply.uploads.hasFailures));
	const failedElsewhereNames = $derived(
		new Intl.ListFormat(getLocale()).format(
			failedElsewhere.map((reply) => reply.replyTargetName ?? m.thread_the_thread())
		)
	);
	let bodyField = $state<HTMLTextAreaElement | null>(null);
	let imagePicker = $state<ReturnType<typeof ComposerImagePicker> | null>(null);
	let barHeight = $state(64);
	/** The images that sends from this bar are waiting on; each target has its own. */
	let waitingUploads: ComposerImageUploads[] = [];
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
		const maximumHeight = Math.min(
			MAXIMUM_FIELD_HEIGHT_PX,
			VisibleViewport.height() * MAXIMUM_FIELD_HEIGHT_SHARE
		);
		bodyField.style.height = 'auto';
		bodyField.style.height = `${Math.min(bodyField.scrollHeight, maximumHeight)}px`;
		bodyField.style.overflowY = bodyField.scrollHeight > maximumHeight ? 'auto' : 'hidden';
	}

	$effect(() => {
		void draft.bodyMarkdown;
		fitFieldHeight();
	});

	// An error about one reply's text doesn't apply once the bar switches to another's. A send still
	// waiting for its uploads keeps the draft, images, and target it had when Send was pressed.
	$effect.pre(() => {
		void draft;
		errorMessage = null;
		const unsent = untrack(() => unsentElsewhere);
		if (unsent.some((reply) => reply.draft === draft)) {
			unsentElsewhere = unsent.filter((reply) => reply.draft !== draft);
		}
	});

	// A reply still waiting for its uploads isn't sent once the bar closes.
	onDestroy(() => {
		for (const uploads of waitingUploads) uploads.cancelWaiting();
	});

	// A keyboard opening or the phone turning changes the visible height, and with it the cap.
	$effect(() => VisibleViewport.onResize(fitFieldHeight));

	// Scrolling stops short of the bar, whatever its height, instead of the dock's.
	$effect(() => {
		const root = document.documentElement;
		root.style.setProperty('--docked-reply-composer-height', `${barHeight + 16}px`);
		return () => root.style.removeProperty('--docked-reply-composer-height');
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const form = event.currentTarget as HTMLFormElement;
		const sendButton = event.submitter;
		const isKeyboardSend = !wasSendClickedByPointer;
		wasSendClickedByPointer = false;
		// A shortcut pressed again during a send is ignored, so it can't end that send's wait.
		const uploads = imageUploads;
		if (targetDeleted || uploads.isSending) return;
		const submittedDraft = draft;
		const submittedTargetName = replyTargetName;
		const sendToSubmittedTarget = onSubmit;
		waitingUploads.push(uploads);
		// Whether the reader stayed on this reply until it went out, before the send itself moves the
		// bar back to the thread's draft.
		let wasReplyKept = false;
		const send = (bodyMarkdown: string, images: ImageAttachment[]) => {
			wasReplyKept = sendToSubmittedTarget(bodyMarkdown, images);
		};
		const result = await submitReply(submittedDraft, uploads, send).finally(
			() => (waitingUploads = waitingUploads.filter((waiting) => waiting !== uploads))
		);
		// Sending a reply to someone moves the bar back to the thread's draft, so only a reply the bar
		// moved on from while it waited keeps its problem off screen.
		const isSubmittedDraftShown = draft === submittedDraft;
		if (result.kind === 'sent') {
			if (isSubmittedDraftShown) errorMessage = null;
			// Send pressed from a keyboard keeps focus, or loses it to the page while Send is disabled
			// for uploads; return it to the field. A tap leaves focus where it was, so a phone keyboard
			// the reader closed stays closed, and a reader who moved to another draft keeps their place.
			const focused = document.activeElement;
			if (isKeyboardSend && wasReplyKept && focused !== bodyField) {
				if (!focused || focused === document.body || focused === sendButton) bodyField?.focus();
			}
			return;
		}
		if (!isSubmittedDraftShown) {
			// Its images, failure notice and Retry wait with its draft, so say where to find them.
			if (uploads.hasFailures) {
				unsentElsewhere = [
					...unsentElsewhere.filter((reply) => reply.draft !== submittedDraft),
					{ draft: submittedDraft, uploads, replyTargetName: submittedTargetName }
				];
			}
			return;
		}
		errorMessage = result.kind === 'invalid-body' ? result.errorMessage : null;
		focusReplySubmissionProblem(result, bodyField, form);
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
	Pinned to the bottom, as in messaging apps, so a reply can be written from anywhere in the thread.
	Phones fix it to the screen in place of the dock, with a spacer that keeps the end of the thread
	scrollable above it. From desktop up it sticks to the bottom of the thread's column instead, over
	the column's bottom padding, with room below it for an on-screen keyboard to scroll past.
-->
<div
	aria-hidden="true"
	class="mt-6 desktop:hidden"
	style:height="calc({barHeight}px + var(--keyboard-inset, 0px))"
></div>
<form
	data-docked-reply-composer
	bind:offsetHeight={barHeight}
	class="group fixed inset-x-0 bottom-[var(--keyboard-inset,0px)] z-30 border-t bg-surface px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] data-keyboard-open:pb-2 desktop:sticky desktop:inset-x-auto desktop:mt-6 desktop:mb-[calc(var(--keyboard-inset,0px)-1rem)] desktop:border-t-0 desktop:bg-background desktop:px-0 desktop:pb-4"
	aria-label={fieldLabel}
	onsubmit={submit}
	novalidate
	{@attach submitFormOnShortcut}
	{@attach stayAboveOnScreenKeyboard}
	{@attach acceptPastedAndDroppedImages(imageUploads)}
>
	<div class="relative mx-auto max-w-3xl">
		{#if targetDeleted}<p role="status" class="text-sm">
				{m.thread_reply_deleted()}
				{m.error_parent_reply_unavailable()}
			</p>{/if}
		<MentionSuggestions field={bodyField} placement="above" />
		<p class="sr-only" aria-live="polite">
			{replyTargetName ? m.thread_replying_to({ name: replyTargetName }) : ''}
		</p>
		<!-- Never taller than the space above a keyboard less one mention suggestion, so the chip,
			buttons, and that suggestion stay on screen. The mention list sits outside it, and the padding
			leaves room for the box's outlines. -->
		<div class="-m-1 max-h-[calc(100dvh-var(--keyboard-inset,0px)-4.5rem)] overflow-y-auto p-1">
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
			<!-- One notice however many failed, kept short (one line above a keyboard), so it never crowds
			out the thread or the chip. -->
			{#if failedElsewhere.length > 0}
				{@const [onlyReply] = failedElsewhere}
				<p
					class="mb-2 max-h-12 overflow-y-auto px-2 text-sm text-error group-data-keyboard-open:max-h-5"
					role="alert"
				>
					{#if failedElsewhere.length > 1}
						{m.thread_replies_not_sent({ names: failedElsewhereNames })}
					{:else if onlyReply.replyTargetName}
						{m.thread_reply_to_someone_not_sent({ name: onlyReply.replyTargetName })}
					{:else}
						{m.thread_reply_to_thread_not_sent()}
					{/if}
				</p>
			{/if}
			{#if errorMessage}
				<p id={errorId} class="mb-2 px-2 text-sm text-error" role="alert">{errorMessage}</p>
			{/if}
			<!-- One box holds the images, the field, and its buttons, so it reads as a single message. -->
			<div
				class="rounded-3xl border bg-surface-container group-data-dragging-files:outline-2 group-data-dragging-files:outline-offset-2 group-data-dragging-files:outline-primary group-data-dragging-files:outline-dashed has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-primary has-[textarea[aria-invalid=true]]:border-error"
			>
				<div
					class="max-h-[calc((100dvh-var(--keyboard-inset,0px))*0.3)] overflow-y-auto px-2 has-[fieldset]:pt-2"
				>
					<ComposerImagePicker bind:this={imagePicker} uploads={imageUploads} compact />
				</div>
				<div class="flex items-end gap-1 p-1">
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
						class="min-h-11 flex-1 resize-none border-0 bg-transparent px-1 py-2.5 text-base shadow-none outline-none focus:ring-0"
						maxlength={REPLY_BODY_MAX_LENGTH}
						aria-invalid={errorMessage ? 'true' : undefined}
						aria-describedby={errorMessage ? errorId : undefined}></textarea>
					<Button
						variant="ghost"
						size="icon"
						type="submit"
						class="text-primary"
						disabled={targetDeleted || imageUploads.isSending}
						aria-label={imageUploads.isSending
							? m.composer_image_uploading()
							: m.thread_send_reply()}
						onmousedown={keepFieldFocused}
						onclick={(event) => (wasSendClickedByPointer = event.detail > 0)}
						><SendHorizontal size={22} /></Button
					>
				</div>
			</div>
		</div>
	</div>
</form>

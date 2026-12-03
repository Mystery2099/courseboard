<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import EditorDialog from '#lib/components/EditorDialog.svelte';
	import MarkdownFormattingHelp from './MarkdownFormattingHelp.svelte';
	import MentionSuggestions from './MentionSuggestions.svelte';
	import ComposerImagePicker from './ComposerImagePicker.svelte';
	import { ComposerImageUploads } from '#lib/client/content/ComposerImageUploads.svelte.ts';
	import { submitFormOnShortcut } from '#lib/client/hotkeys/FormSubmitShortcut.ts';
	import { formatMarkdownOnShortcut } from '#lib/client/hotkeys/MarkdownFormattingShortcuts.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { createMutation, useQueryClient } from '@tanstack/svelte-query';
	import {
		describeErrorCode,
		describeFieldIssues,
		describeRequestFailure,
		focusFirstInvalidField
	} from '#lib/client/ErrorPresentation.ts';
	import { PostApiClient, postQueryKeys } from '#lib/client/content/PostApiClient.ts';
	import {
		ComposerDraftTarget,
		type ComposerDraft,
		type ComposerDraftText
	} from '#lib/client/content/ComposerDrafts.svelte.ts';
	import { getAccountLocalData } from '#lib/client/AccountLocalData.ts';
	import {
		POST_BODY_MAX_LENGTH,
		POST_TITLE_MAX_LENGTH,
		createPostSchema,
		type CreatePostRequest,
		type PostDetailResponse,
		type ThreadKind
	} from '#lib/contracts/PostContract.ts';

	let {
		open = $bindable(false),
		courseId,
		kind,
		onCreated
	}: {
		open?: boolean;
		courseId: string;
		kind: ThreadKind;
		onCreated: (post: PostDetailResponse) => void;
	} = $props();

	const formId = $props.id();
	const queryClient = useQueryClient();
	const composerDrafts = getAccountLocalData().composerDrafts;
	// Closing the dialog keeps the draft; each channel of each course has its own.
	const draft = $derived(composerDrafts.open(ComposerDraftTarget.newPost(courseId, kind)));
	let fieldErrors = $state<{ title?: string; bodyMarkdown?: string }>({});
	let bodyField = $state<HTMLTextAreaElement | null>(null);
	// Uploaded images aren't part of the saved draft, so they stay with this dialog.
	const imageUploads = new ComposerImageUploads();
	let altTextErrors = $state<Record<string, string | undefined>>({});
	let isWaitingForImages = $state(false);
	let hasFailedImages = $state(false);
	let isDraggingFiles = $state(false);

	// Images can be pasted or dropped anywhere in the form, as in chat apps.
	function pasteImages(event: ClipboardEvent) {
		if (imageUploads.addFromTransfer(event.clipboardData)) event.preventDefault();
	}

	function showDropTarget(event: DragEvent) {
		if (!event.dataTransfer?.types.includes('Files')) return;
		event.preventDefault();
		isDraggingFiles = true;
	}

	function dropImages(event: DragEvent) {
		event.preventDefault();
		isDraggingFiles = false;
		imageUploads.addFromTransfer(event.dataTransfer);
	}

	interface PublishRequest {
		request: CreatePostRequest;
		submittedDraft: ComposerDraft;
		submittedText: ComposerDraftText;
	}

	const publishMutation = createMutation(() => ({
		mutationFn: ({ request }: PublishRequest) => PostApiClient.createPost(courseId, request),
		onSuccess: async (post, { submittedDraft, submittedText }) => {
			// The draft that was sent, even if the dialog has since moved to another channel, keeping
			// anything typed while it was publishing.
			submittedDraft.clearIfUnchanged(submittedText);
			imageUploads.clear();
			await queryClient.invalidateQueries({ queryKey: postQueryKeys.lists(courseId) });
			open = false;
			onCreated(post);
		}
	}));

	const isSubmitting = $derived(publishMutation.isPending || isWaitingForImages);
	const submitLabel = $derived(isSubmitting ? m.post_composer_posting() : m.post_composer_post());

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (isSubmitting) return;
		const form = event.currentTarget as HTMLFormElement;
		// Captured now, so text typed while uploads finish isn't treated as sent.
		const submittedDraft = draft;
		const submittedText = { title: draft.title, bodyMarkdown: draft.bodyMarkdown };
		const textCheck = createPostSchema.safeParse({ kind, ...submittedText });
		altTextErrors = Object.fromEntries(
			imageUploads.images
				.filter((image) => !image.altText.trim())
				.map((image) => [image.localId, describeErrorCode('alt-text-required')])
		);
		fieldErrors = textCheck.success ? {} : describeFieldIssues(textCheck.error);
		if (!textCheck.success || Object.keys(altTextErrors).length > 0) {
			void focusFirstInvalidField(form);
			return;
		}
		// Posting waits for uploads still running; failed ones must be retried or removed first.
		isWaitingForImages = true;
		await imageUploads.settle();
		isWaitingForImages = false;
		hasFailedImages = imageUploads.hasFailures;
		if (hasFailedImages) return;
		const parsed = createPostSchema.safeParse({
			...textCheck.data,
			images: imageUploads.toAttachments()
		});
		if (!parsed.success) return;
		publishMutation.mutate({ request: parsed.data, submittedDraft, submittedText });
	}
</script>

<EditorDialog
	bind:open
	title={kind === 'question' ? m.post_composer_ask_question() : m.post_composer_start_discussion()}
	description={m.post_composer_description()}
	{formId}
	{submitLabel}
	{isSubmitting}
>
	<form
		id={formId}
		class={[
			'flex flex-col gap-5 rounded-card outline-offset-8',
			isDraggingFiles && 'outline-2 outline-primary outline-dashed'
		]}
		onsubmit={submit}
		onpaste={pasteImages}
		ondragover={showDropTarget}
		ondragleave={(event) => {
			if (!event.currentTarget.contains(event.relatedTarget as Node | null))
				isDraggingFiles = false;
		}}
		ondrop={dropImages}
		novalidate
		{@attach submitFormOnShortcut}
	>
		<label class="flex flex-col gap-1">
			<span class="text-sm font-semibold">{m.common_title()}</span>
			<input
				type="text"
				class="min-h-12 rounded-field px-4 py-2 text-base"
				bind:value={draft.title}
				maxlength={POST_TITLE_MAX_LENGTH}
				aria-invalid={fieldErrors.title ? 'true' : undefined}
				aria-describedby={fieldErrors.title ? `${formId}-title-error` : undefined}
			/>
			{#if fieldErrors.title}
				<span id="{formId}-title-error" class="text-sm text-error" role="alert"
					>{fieldErrors.title}</span
				>
			{/if}
		</label>
		<div class="relative">
			<label class="flex flex-col gap-1">
				<span class="text-sm font-semibold">
					{kind === 'question'
						? m.post_composer_question_body()
						: m.post_composer_discussion_body()}
				</span>
				<textarea
					{@attach formatMarkdownOnShortcut}
					bind:this={bodyField}
					class="min-h-48 rounded-field px-4 py-3 text-base"
					bind:value={draft.bodyMarkdown}
					maxlength={POST_BODY_MAX_LENGTH}
					aria-invalid={fieldErrors.bodyMarkdown ? 'true' : undefined}
					aria-describedby={fieldErrors.bodyMarkdown
						? `${formId}-body-help ${formId}-body-error`
						: `${formId}-body-help`}></textarea>
				{#if fieldErrors.bodyMarkdown}
					<span id="{formId}-body-error" class="text-sm text-error" role="alert"
						>{fieldErrors.bodyMarkdown}</span
					>
				{/if}
			</label>
			<MentionSuggestions field={bodyField} />
		</div>
		<MarkdownFormattingHelp id="{formId}-body-help" allowsMentions />
		<ComposerImagePicker uploads={imageUploads} {altTextErrors} />
		{#if hasFailedImages && imageUploads.hasFailures}
			<p class="text-sm text-error" role="alert">{m.post_composer_images_failed()}</p>
		{/if}
		{#if publishMutation.error}
			<p class="text-sm text-error" role="alert">
				{describeRequestFailure(publishMutation.error, m.post_composer_publish_failed)}
			</p>
		{/if}
		<!-- On phones the header carries Post, and the close button cancels. -->
		<div class="flex gap-2 max-tablet:hidden">
			<Button variant="filled" type="submit" disabled={isSubmitting}>{submitLabel}</Button>
			<Button variant="outlined" onclick={() => (open = false)}>{m.common_cancel()}</Button>
		</div>
	</form>
</EditorDialog>

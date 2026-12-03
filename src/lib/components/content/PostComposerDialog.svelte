<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import EditorDialog from '#lib/components/EditorDialog.svelte';
	import MarkdownFormattingHelp from './MarkdownFormattingHelp.svelte';
	import MentionSuggestions from './MentionSuggestions.svelte';
	import ComposerImagePicker from './ComposerImagePicker.svelte';
	import { ComposerImageUploads } from '#lib/client/content/ComposerImageUploads.svelte.ts';
	import { onAccountChange } from '#lib/client/AccountChange.svelte.ts';
	import { acceptPastedAndDroppedImages } from '#lib/client/content/ComposerImageTransfer.ts';
	import { submitFormOnShortcut } from '#lib/client/hotkeys/FormSubmitShortcut.ts';
	import { formatMarkdownOnShortcut } from '#lib/client/hotkeys/MarkdownFormattingShortcuts.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { createMutation, useQueryClient } from '@tanstack/svelte-query';
	import { SvelteSet } from 'svelte/reactivity';
	import {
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
	const accountLocalData = getAccountLocalData();
	const composerDrafts = accountLocalData.composerDrafts;
	// Closing the dialog keeps the draft; each channel of each course has its own.
	const draft = $derived(composerDrafts.open(ComposerDraftTarget.newPost(courseId, kind)));
	let fieldErrors = $state<{ title?: string; bodyMarkdown?: string }>({});
	let bodyField = $state<HTMLTextAreaElement | null>(null);
	// Uploaded images aren't part of the saved draft, so they stay with this dialog.
	const imageUploads = new ComposerImageUploads();

	interface PublishRequest {
		request: CreatePostRequest;
		submittedDraft: ComposerDraft;
		submittedText: ComposerDraftText;
		/** Who sent it. While it is pending, that account can't post again, even after switching back. */
		accountId: string | null;
		/**
		 * How many account changes had happened when it was sent. A reply that arrives after any
		 * sign-out or switch, even back to the same account, leaves the dialog alone.
		 */
		accountSession: number;
	}

	let accountSession = $state(0);
	const isSameAccountSession = (sentInSession: number) => sentInSession === accountSession;
	// The accounts with a publish still out. The mutation itself only remembers the latest one.
	const publishingAccountIds = new SvelteSet<string | null>();

	const publishMutation = createMutation(() => ({
		mutationFn: ({ request }: PublishRequest) => PostApiClient.createPost(courseId, request),
		onMutate: ({ accountId }) => {
			publishingAccountIds.add(accountId);
		},
		onSettled: (_post, _error, { accountId }) => {
			publishingAccountIds.delete(accountId);
		},
		onSuccess: async (post, { submittedDraft, submittedText, accountSession: sentInSession }) => {
			// The draft that was sent, even if the dialog has since moved to another channel, keeping
			// anything typed while it was publishing.
			submittedDraft.clearIfUnchanged(submittedText);
			await queryClient.invalidateQueries({ queryKey: postQueryKeys.lists(courseId) });
			if (!isSameAccountSession(sentInSession)) return;
			imageUploads.clear();
			open = false;
			onCreated(post);
		},
		// The images unlock for another try.
		onError: (_error, { accountSession: sentInSession }) => {
			if (isSameAccountSession(sentInSession)) imageUploads.cancelWaiting();
		}
	}));

	// The next account starts clean, without the images chosen before. An earlier publish still
	// finishes, but leaves this dialog alone.
	onAccountChange(accountLocalData, () => {
		accountSession++;
		imageUploads.clear();
	});
	const publishVariables = $derived(publishMutation.variables);
	// Post stays disabled while this account's own publish is out, so switching away and back can't
	// send the same post twice. Another account's publish doesn't hold it.
	const isOwnPublishPending = $derived(publishingAccountIds.has(accountLocalData.currentAccountId));
	// A failure is shown only to the session that sent it.
	const publishError = $derived(
		publishVariables && isSameAccountSession(publishVariables.accountSession)
			? publishMutation.error
			: null
	);

	// Closing the dialog, or leaving the page, cancels a post still waiting for its uploads. A post
	// already sent keeps its images locked until it succeeds or fails, even after closing.
	$effect(() => {
		if (!open && !isOwnPublishPending) imageUploads.cancelWaiting();
	});
	$effect(() => () => imageUploads.cancelWaiting());

	const isSubmitting = $derived(isOwnPublishPending || imageUploads.isSending);
	const submitLabel = $derived(isSubmitting ? m.post_composer_posting() : m.post_composer_post());

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (isSubmitting) return;
		const form = event.currentTarget as HTMLFormElement;
		// Captured now, so text typed while uploads finish isn't treated as sent.
		const submittedDraft = draft;
		const submittedText = { title: draft.title, bodyMarkdown: draft.bodyMarkdown };
		const textCheck = createPostSchema.safeParse({ kind, ...submittedText });
		const isAltTextValid = imageUploads.checkAltText();
		fieldErrors = textCheck.success ? {} : describeFieldIssues(textCheck.error);
		if (!textCheck.success || !isAltTextValid) {
			void focusFirstInvalidField(form);
			return;
		}
		// Posting waits for uploads still running; failed ones must be retried or removed first.
		const images = await imageUploads.waitForAttachments();
		if (!images) return;
		publishMutation.mutate({
			request: { ...textCheck.data, images },
			submittedDraft,
			submittedText,
			accountId: accountLocalData.currentAccountId,
			accountSession
		});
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
		class="flex flex-col gap-5 rounded-card outline-offset-8 data-dragging-files:outline-2 data-dragging-files:outline-primary data-dragging-files:outline-dashed"
		onsubmit={submit}
		novalidate
		{@attach submitFormOnShortcut}
		{@attach acceptPastedAndDroppedImages(imageUploads)}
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
		<ComposerImagePicker uploads={imageUploads} />
		{#if publishError}
			<p class="text-sm text-error" role="alert">
				{describeRequestFailure(publishError, m.post_composer_publish_failed)}
			</p>
		{/if}
		<!-- On phones the header carries Post, and the close button cancels. -->
		<div class="flex gap-2 max-tablet:hidden">
			<Button variant="filled" type="submit" disabled={isSubmitting}>{submitLabel}</Button>
			<Button variant="outlined" onclick={() => (open = false)}>{m.common_cancel()}</Button>
		</div>
	</form>
</EditorDialog>

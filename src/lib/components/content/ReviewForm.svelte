<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import ComposerImagePicker from './ComposerImagePicker.svelte';
	import { ComposerImageUploads } from '#lib/client/content/ComposerImageUploads.svelte.ts';
	import { getAccountLocalData } from '#lib/client/AccountLocalData.ts';
	import { onAccountChange } from '#lib/client/AccountChange.svelte.ts';
	import { acceptPastedAndDroppedImages } from '#lib/client/content/ComposerImageTransfer.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { createForm, revalidateLogic } from '@tanstack/svelte-form';
	import { createMutation, useQueryClient } from '@tanstack/svelte-query';
	import { untrack } from 'svelte';
	import type { ZodError } from 'zod';
	import type { ImageAttachment } from '#lib/contracts/ImageContract.ts';
	import {
		describeFieldIssues,
		describeRequestFailure,
		focusFirstInvalidField
	} from '#lib/client/ErrorPresentation.ts';
	import { ReviewMutations } from '#lib/client/content/ReviewMutations.ts';
	import {
		formatTerm,
		HISTORY_STATUS_LABELS
	} from '#lib/client/history/AcademicHistoryPresentation.ts';
	import {
		POST_BODY_MAX_LENGTH,
		POST_TITLE_MAX_LENGTH,
		type PostDetailResponse
	} from '#lib/contracts/PostContract.ts';
	import {
		createReviewSchema,
		updateReviewSchema,
		type CreateReviewRequest,
		type ReviewAttemptResponse,
		type UpdateReviewRequest
	} from '#lib/contracts/ReviewContract.ts';
	import { submitFormOnShortcut } from '#lib/client/hotkeys/FormSubmitShortcut.ts';
	import { formatMarkdownOnShortcut } from '#lib/client/hotkeys/MarkdownFormattingShortcuts.ts';

	let {
		courseId,
		attempts = [],
		editedReview = null,
		isOpen = true,
		onSaved,
		onCancel
	}: {
		courseId: string;
		attempts?: ReviewAttemptResponse[];
		editedReview?: PostDetailResponse | null;
		/** False while a composer that keeps its draft is collapsed. */
		isOpen?: boolean;
		onSaved: (post: PostDetailResponse) => void;
		onCancel: () => void;
	} = $props();

	interface ReviewFormValues {
		title: string;
		bodyMarkdown: string;
		workload: number | '';
		wouldTakeAgain: boolean | '';
		historyEntryId: string;
		disclosureAcknowledged: boolean;
	}

	type ReviewSubmission =
		| { kind: 'create'; request: CreateReviewRequest }
		| { kind: 'update'; postId: string; request: UpdateReviewRequest };

	type ParsedReviewSubmission =
		{ success: true; submission: ReviewSubmission } | { success: false; error: ZodError };

	const reviewMutations = new ReviewMutations(useQueryClient());
	let formElement: HTMLFormElement;
	// Uploaded images stay with this form. An edit starts from the review's own.
	const imageUploads = new ComposerImageUploads();
	untrack(() => {
		if (editedReview) imageUploads.startFrom(editedReview.images);
	});
	$effect(() => () => imageUploads.cancelWaiting());
	// The next account starts without the images chosen before, and a save the previous account
	// sent leaves the form alone when it finishes.
	let accountSession = $state(0);
	onAccountChange(getAccountLocalData(), () => {
		accountSession++;
		imageUploads.clear();
	});
	let isAltTextValid = true;

	const saveMutation = createMutation(() => ({
		mutationFn: ({ submission }: { submission: ReviewSubmission; accountSession: number }) =>
			submission.kind === 'create'
				? reviewMutations.createReview(courseId, submission.request)
				: reviewMutations.updateReview(courseId, submission.postId, submission.request),
		onSuccess: (post, { accountSession: sentInSession }) => {
			if (sentInSession !== accountSession) return;
			imageUploads.clear();
			onSaved(post);
		},
		// The images unlock for another try.
		onError: (_error, { accountSession: sentInSession }) => {
			if (sentInSession === accountSession) imageUploads.cancelWaiting();
		}
	}));
	const saveError = $derived(
		saveMutation.variables?.accountSession === accountSession ? saveMutation.error : null
	);
	// Collapsing or closing the form cancels a save still waiting for its uploads. A save already
	// sent keeps its images locked until it succeeds or fails.
	$effect(() => {
		if (!isOpen && !saveMutation.isPending) imageUploads.cancelWaiting();
	});
	const isSaving = $derived(saveMutation.isPending || imageUploads.isSending);

	const form = createForm(() => ({
		defaultValues: untrack((): ReviewFormValues => ({
			title: editedReview?.title ?? '',
			bodyMarkdown: editedReview?.bodyMarkdown ?? '',
			workload: editedReview?.reviewData?.workload ?? '',
			wouldTakeAgain: editedReview?.reviewData?.wouldTakeAgain ?? '',
			historyEntryId: attempts[0]?.id ?? '',
			disclosureAcknowledged: false
		})),
		// Checked on every submit, then again on each change until the errors are fixed.
		canSubmitWhenInvalid: true,
		validationLogic: revalidateLogic(),
		validators: {
			onDynamic: ({ value }) => {
				const parsed = parseSubmission(value);
				return parsed.success ? undefined : { fields: describeFieldIssues(parsed.error) };
			}
		},
		// Waiting keeps the form submitting until the save ends; saveMutation.error shows a failure.
		onSubmit: async ({ value }) => {
			const parsed = parseSubmission(value);
			if (!parsed.success) return;
			if (!isAltTextValid) {
				void focusFirstInvalidField(formElement);
				return;
			}
			// Saving waits for uploads still running; failed ones must be retried or removed first.
			const images = await imageUploads.waitForAttachments();
			if (!images) return;
			await saveMutation
				.mutateAsync({ submission: withImages(parsed.submission, images), accountSession })
				.catch(() => undefined);
		},
		onSubmitInvalid: () => void focusFirstInvalidField(formElement)
	}));

	const historyEntryId = form.useSelector((state) => state.values.historyEntryId);
	const selectedAttempt = $derived(
		attempts.find((attempt) => attempt.id === historyEntryId.current)
	);
	const snapshot = $derived(editedReview?.reviewData ?? selectedAttempt);
	const acknowledgedSnapshotKey = $derived(
		selectedAttempt
			? `${selectedAttempt.id}:${selectedAttempt.status}:${selectedAttempt.term.season}:${selectedAttempt.term.year}`
			: ''
	);

	// The acknowledgement covers one entry's status and term; history may change while this is open.
	$effect(() => {
		void acknowledgedSnapshotKey;
		untrack(() => form.setFieldValue('disclosureAcknowledged', false));
	});

	$effect(() => {
		if (editedReview || selectedAttempt) return;
		const firstAttemptId = attempts[0]?.id ?? '';
		untrack(() => form.setFieldValue('historyEntryId', firstAttemptId));
	});

	/** Builds the request for the API, or the issues that stop it from being sent. */
	function parseSubmission(values: ReviewFormValues): ParsedReviewSubmission {
		const changes = {
			title: values.title,
			bodyMarkdown: values.bodyMarkdown,
			workload: values.workload,
			wouldTakeAgain: values.wouldTakeAgain
		};
		if (editedReview) {
			const parsed = updateReviewSchema.safeParse(changes);
			return parsed.success
				? {
						success: true,
						submission: { kind: 'update', postId: editedReview.id, request: parsed.data }
					}
				: parsed;
		}
		const parsed = createReviewSchema.safeParse({
			...changes,
			historyEntryId: values.historyEntryId,
			acknowledgedStatus: selectedAttempt?.status,
			acknowledgedTerm: selectedAttempt?.term,
			disclosureAcknowledged: values.disclosureAcknowledged
		});
		return parsed.success
			? { success: true, submission: { kind: 'create', request: parsed.data } }
			: parsed;
	}

	function withImages(submission: ReviewSubmission, images: ImageAttachment[]): ReviewSubmission {
		// Spreading the union would mix the two request types, so each kind is rebuilt on its own.
		return submission.kind === 'create'
			? { ...submission, request: { ...submission.request, images } }
			: { ...submission, request: { ...submission.request, images } };
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		if (form.state.isSubmitting || imageUploads.isSending) return;
		isAltTextValid = imageUploads.checkAltText();
		void form.handleSubmit();
	}
</script>

<form
	bind:this={formElement}
	class="rounded-card outline-offset-8 data-dragging-files:outline-2 data-dragging-files:outline-primary data-dragging-files:outline-dashed"
	onsubmit={submit}
	novalidate
	{@attach submitFormOnShortcut}
	{@attach acceptPastedAndDroppedImages(imageUploads)}
>
	<fieldset class="flex min-w-0 flex-col gap-5" disabled={saveMutation.isPending}>
		<legend class="mb-4 text-lg font-semibold">
			{editedReview ? m.review_form_edit_legend() : m.review_form_create_legend()}
		</legend>
		<!-- Locked while uploads finish, so what is saved is what was on screen at Save. -->
		<fieldset class="contents" disabled={imageUploads.isSending}>
			{#if editedReview && snapshot}
				<p class="text-sm text-on-surface-variant">
					{m.review_form_fixed_snapshot({
						status: HISTORY_STATUS_LABELS[snapshot.status](),
						term: formatTerm(snapshot.term)
					})}
				</p>
			{:else}
				<form.Field name="historyEntryId">
					{#snippet children(field)}
						{@const isInvalid = field.state.meta.errors.length > 0}
						<label class="flex min-w-0 flex-col gap-1">
							<span class="text-sm font-semibold">{m.review_form_attempt()}</span>
							<select
								class="min-h-12 w-full min-w-0 rounded-field px-4 py-2 text-base"
								bind:value={() => field.state.value, (value) => field.handleChange(value)}
								aria-invalid={isInvalid ? 'true' : undefined}
								aria-describedby={isInvalid ? 'review-attempt-error' : undefined}
							>
								{#each attempts as attempt (attempt.id)}
									<option value={attempt.id}>
										{HISTORY_STATUS_LABELS[attempt.status]()} · {formatTerm(attempt.term)}
									</option>
								{/each}
							</select>
							{#if isInvalid}
								<span id="review-attempt-error" class="text-sm text-error" role="alert">
									{m.review_form_attempt_required()}
								</span>
							{/if}
							<span class="text-sm text-on-surface-variant">{m.review_form_attempt_fixed()}</span>
						</label>
					{/snippet}
				</form.Field>
			{/if}
			<div class="grid gap-5 tablet:grid-cols-2">
				<form.Field name="workload">
					{#snippet children(field)}
						{@const isInvalid = field.state.meta.errors.length > 0}
						<label class="flex min-w-0 flex-col gap-1">
							<span class="text-sm font-semibold">{m.review_facts_workload()}</span>
							<select
								class="min-h-12 w-full rounded-field px-4 py-2 text-base"
								bind:value={() => field.state.value, (value) => field.handleChange(value)}
								aria-invalid={isInvalid ? 'true' : undefined}
								aria-describedby={isInvalid ? 'review-workload-error' : undefined}
							>
								<option value="">{m.review_form_workload_placeholder()}</option>
								<option value={1}>{m.review_form_workload_1()}</option>
								<option value={2}>{m.review_form_workload_2()}</option>
								<option value={3}>{m.review_form_workload_3()}</option>
								<option value={4}>{m.review_form_workload_4()}</option>
								<option value={5}>{m.review_form_workload_5()}</option>
							</select>
							{#if isInvalid}
								<span id="review-workload-error" class="text-sm text-error" role="alert">
									{m.review_form_workload_required()}
								</span>
							{/if}
						</label>
					{/snippet}
				</form.Field>
				<form.Field name="wouldTakeAgain">
					{#snippet children(field)}
						{@const isInvalid = field.state.meta.errors.length > 0}
						<label class="flex min-w-0 flex-col gap-1">
							<span class="text-sm font-semibold">{m.review_form_take_again()}</span>
							<select
								class="min-h-12 w-full rounded-field px-4 py-2 text-base"
								bind:value={() => field.state.value, (value) => field.handleChange(value)}
								aria-invalid={isInvalid ? 'true' : undefined}
								aria-describedby={isInvalid ? 'review-take-again-error' : undefined}
							>
								<option value="">{m.review_form_take_again_placeholder()}</option>
								<option value={true}>{m.common_yes()}</option>
								<option value={false}>{m.common_no()}</option>
							</select>
							{#if isInvalid}
								<span id="review-take-again-error" class="text-sm text-error" role="alert">
									{m.review_form_take_again_required()}
								</span>
							{/if}
						</label>
					{/snippet}
				</form.Field>
			</div>
			<form.Field name="title">
				{#snippet children(field)}
					{@const error = field.state.meta.errors[0]}
					<label class="flex flex-col gap-1">
						<span class="text-sm font-semibold">{m.common_title()}</span>
						<input
							type="text"
							class="min-h-12 rounded-field px-4 py-2 text-base"
							bind:value={() => field.state.value, (value) => field.handleChange(value)}
							maxlength={POST_TITLE_MAX_LENGTH}
							aria-invalid={error ? 'true' : undefined}
							aria-describedby={error ? 'review-title-error' : undefined}
						/>
						{#if error}
							<span id="review-title-error" class="text-sm text-error" role="alert">
								{error}
							</span>
						{/if}
					</label>
				{/snippet}
			</form.Field>
			<form.Field name="bodyMarkdown">
				{#snippet children(field)}
					{@const error = field.state.meta.errors[0]}
					<label class="flex flex-col gap-1">
						<span class="text-sm font-semibold">{m.review_form_body()}</span>
						<textarea
							{@attach formatMarkdownOnShortcut}
							class="min-h-40 rounded-field px-4 py-2 text-base"
							bind:value={() => field.state.value, (value) => field.handleChange(value)}
							maxlength={POST_BODY_MAX_LENGTH}
							aria-invalid={error ? 'true' : undefined}
							aria-describedby={error ? 'review-body-error' : undefined}></textarea>
						{#if error}
							<span id="review-body-error" class="text-sm text-error" role="alert">
								{error}
							</span>
						{/if}
					</label>
				{/snippet}
			</form.Field>
		</fieldset>
		<ComposerImagePicker uploads={imageUploads} />
		{#if !editedReview && selectedAttempt}
			<fieldset class="contents" disabled={imageUploads.isSending}>
				<form.Field name="disclosureAcknowledged">
					{#snippet children(field)}
						{@const isInvalid = field.state.meta.errors.length > 0}
						<div class="border-l-2 border-on-warning-container pl-3">
							<p id="review-disclosure" class="text-sm">
								{m.review_form_disclosure({
									status: HISTORY_STATUS_LABELS[selectedAttempt.status](),
									term: formatTerm(selectedAttempt.term)
								})}
							</p>
							<label class="mt-3 flex min-h-11 items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="rounded border-outline"
									bind:checked={() => field.state.value, (checked) => field.handleChange(checked)}
									aria-invalid={isInvalid ? 'true' : undefined}
									aria-describedby={isInvalid
										? 'review-disclosure review-disclosure-error'
										: 'review-disclosure'}
								/>
								{m.review_form_disclosure_acknowledgement()}
							</label>
							{#if isInvalid}
								<p id="review-disclosure-error" class="mt-1 text-sm text-error" role="alert">
									{m.review_form_disclosure_required()}
								</p>
							{/if}
						</div>
					{/snippet}
				</form.Field>
			</fieldset>
		{/if}
		{#if saveError}
			<p class="text-sm text-error" role="alert">
				{describeRequestFailure(saveError, m.review_form_save_failed)}
			</p>
		{/if}
		<div class="flex flex-wrap gap-2">
			<Button variant="filled" type="submit" disabled={isSaving}
				>{isSaving
					? m.common_saving()
					: editedReview
						? m.common_save_changes()
						: m.review_form_publish()}</Button
			>
			<Button variant="outlined" disabled={saveMutation.isPending} onclick={onCancel}
				>{m.common_cancel()}</Button
			>
		</div>
	</fieldset>
</form>

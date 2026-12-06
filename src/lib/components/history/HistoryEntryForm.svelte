<script lang="ts">
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createForm, revalidateLogic } from '@tanstack/svelte-form';
	import { createMutation, useQueryClient } from '@tanstack/svelte-query';
	import { tick, untrack } from 'svelte';
	import {
		describeFieldIssues,
		describeRequestFailure,
		focusFirstInvalidField
	} from '#lib/client/ErrorPresentation.ts';
	import { AcademicHistoryMutations } from '#lib/client/history/AcademicHistoryMutations.ts';
	import {
		HISTORY_STATUS_LABELS,
		TERM_SEASON_LABELS,
		currentTerm
	} from '#lib/client/history/AcademicHistoryPresentation.ts';
	import {
		HISTORY_STATUSES,
		PRIVATE_NOTE_MAX_LENGTH,
		TERM_SEASONS,
		updateHistoryEntrySchema,
		type HistoryCourseResponse,
		type HistoryStatus,
		type HistoryVisibility,
		type OwnHistoryEntryResponse,
		type TermSeason,
		type UpdateHistoryEntryRequest
	} from '#lib/contracts/AcademicHistoryContract.ts';
	import CoursePicker from './CoursePicker.svelte';
	import { focusWhenDialogOpens } from '#lib/client/focus/DialogOpeningFocus.ts';

	let {
		editedEntry,
		presetCourse,
		defaultInstitutionId,
		formId,
		isBusy = $bindable(false),
		onDone
	}: {
		/** Null when recording a new entry. */
		editedEntry: OwnHistoryEntryResponse | null;
		presetCourse: HistoryCourseResponse | null;
		defaultInstitutionId: string | null;
		/** Lets a submit button outside the form, such as a dialog header's, submit it. */
		formId?: string;
		/** True while saving or deleting, for buttons outside the form. */
		isBusy?: boolean;
		onDone: (outcome: 'saved' | 'deleted' | 'cancelled') => void;
	} = $props();

	interface HistoryEntryFormValues {
		course: HistoryCourseResponse | null;
		status: HistoryStatus;
		/** An empty season means no term, which only a planned course may have. */
		term: { season: TermSeason | ''; year: number };
		visibility: HistoryVisibility;
		privateNote: string;
	}

	const historyMutations = new AcademicHistoryMutations(useQueryClient());
	let formElement: HTMLFormElement;
	let isChoosingCourse = $state(untrack(() => !(editedEntry?.course ?? presetCourse)));
	let isConfirmingDelete = $state(false);
	let keepEntryButton = $state<HTMLButtonElement | null>(null);

	const saveMutation = createMutation(() => ({
		mutationFn: ({
			course,
			request
		}: {
			course: HistoryCourseResponse;
			request: UpdateHistoryEntryRequest;
		}) =>
			editedEntry
				? historyMutations.updateEntry(editedEntry.id, request)
				: historyMutations.createEntry({ ...request, courseId: course.id }),
		onSuccess: () => onDone('saved')
	}));

	const deleteMutation = createMutation(() => ({
		mutationFn: (entryId: string) => historyMutations.deleteEntry(entryId),
		onSuccess: () => onDone('deleted')
	}));

	const requestError = $derived(saveMutation.error ?? deleteMutation.error);
	$effect(() => {
		isBusy = saveMutation.isPending || deleteMutation.isPending;
	});

	const form = createForm(() => ({
		defaultValues: untrack((): HistoryEntryFormValues => {
			const term = editedEntry ? editedEntry.term : currentTerm();
			return {
				course: editedEntry?.course ?? presetCourse,
				status: editedEntry?.status ?? 'taking',
				term: { season: term?.season ?? '', year: term?.year ?? currentTerm().year },
				visibility: editedEntry?.visibility ?? 'private',
				privateNote: editedEntry?.privateNote ?? ''
			};
		}),
		// Checked on every submit, then again on each change until the errors are fixed.
		canSubmitWhenInvalid: true,
		validationLogic: revalidateLogic(),
		validators: {
			onDynamic: ({ value }) => {
				if (!value.course) return { fields: { course: m.history_form_course_required() } };
				const parsed = updateHistoryEntrySchema.safeParse(toRequest(value));
				return parsed.success ? undefined : { fields: describeFieldIssues(parsed.error) };
			}
		},
		// Waiting keeps the form submitting until the save ends; saveMutation.error shows a failure.
		onSubmit: async ({ value }) => {
			const parsed = updateHistoryEntrySchema.safeParse(toRequest(value));
			if (value.course && parsed.success) {
				await saveMutation
					.mutateAsync({ course: value.course, request: parsed.data })
					.catch(() => undefined);
			}
		},
		onSubmitInvalid: ({ value }) => void focusFirstProblem(value)
	}));

	const status = form.useSelector((state) => state.values.status);
	const year = form.useSelector((state) => state.values.term.year);
	const yearOptions = $derived.by(() => {
		const latestYear = new Date().getFullYear() + 2;
		const years = Array.from({ length: 32 }, (_, offset) => latestYear - offset);
		return years.includes(year.current) ? years : [...years, year.current];
	});

	function toRequest(values: HistoryEntryFormValues) {
		const { season, year } = values.term;
		return {
			status: values.status,
			term: season ? { season, year } : null,
			visibility: values.visibility,
			privateNote: values.privateNote
		};
	}

	/** The course list has no single control to mark invalid, so its first course takes focus. */
	async function focusFirstProblem(values: HistoryEntryFormValues) {
		if (values.course) return focusFirstInvalidField(formElement);
		await tick();
		formElement.querySelector<HTMLElement>('[data-course-list] button')?.focus();
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		if (form.state.isSubmitting) return;
		void form.handleSubmit();
	}
</script>

<form bind:this={formElement} id={formId} class="flex flex-col gap-5" onsubmit={submit} novalidate>
	<form.Field name="course">
		{#snippet children(field)}
			{@const error = field.state.meta.errors[0]}
			<div class="flex flex-col gap-1">
				<span class="text-sm font-semibold" id="history-course-label"
					>{m.history_form_course()}</span
				>
				{#if isChoosingCourse && !editedEntry}
					<CoursePicker
						{defaultInstitutionId}
						errorId={error ? 'history-course-error' : undefined}
						onSelect={(selected) => {
							field.handleChange(selected);
							isChoosingCourse = false;
						}}
					/>
				{:else if field.state.value}
					{@const course = field.state.value}
					<div
						class="flex items-center justify-between gap-3 rounded-field border border-outline px-4 py-3"
						aria-labelledby="history-course-label"
					>
						<div class="min-w-0">
							<p class="font-mono text-sm font-semibold text-primary">
								{course.code} · {course.institution.name}
							</p>
							<p class="font-semibold wrap-break-word">{course.title}</p>
						</div>
						{#if !editedEntry && !presetCourse}
							<Button
								variant="text"
								size="compact"
								class="shrink-0"
								onclick={() => (isChoosingCourse = true)}>{m.common_change()}</Button
							>
						{/if}
					</div>
				{/if}
				{#if error}
					<p id="history-course-error" class="text-sm text-error" role="alert">
						{error}
					</p>
				{/if}
			</div>
		{/snippet}
	</form.Field>

	<form.Field name="status">
		{#snippet children(field)}
			<div class="flex flex-col gap-1.5">
				<span class="text-sm font-semibold" id="history-status-label"
					>{m.history_form_status()}</span
				>
				<!-- Segments wrap onto a second line when enlarged text no longer fits them in one. -->
				<ToggleGroup.Root
					type="single"
					variant="segment"
					class="flex-wrap"
					aria-labelledby="history-status-label"
					bind:value={
						() => field.state.value,
						(option) => option && field.handleChange(option as HistoryStatus)
					}
				>
					{#each HISTORY_STATUSES as option (option)}
						<ToggleGroup.Item value={option}>{HISTORY_STATUS_LABELS[option]()}</ToggleGroup.Item>
					{/each}
				</ToggleGroup.Root>
			</div>
		{/snippet}
	</form.Field>

	<form.Field name="term">
		{#snippet children(field)}
			{@const error = field.state.meta.errors[0]}
			{@const term = field.state.value}
			<fieldset>
				<legend class="text-sm font-semibold">{m.history_form_term()}</legend>
				<div class="mt-1.5 flex gap-2">
					<label class="flex-1">
						<span class="sr-only">{m.history_form_season()}</span>
						<select
							class="min-h-12 w-full rounded-field px-4 text-base"
							bind:value={() => term.season, (season) => field.handleChange({ ...term, season })}
							aria-invalid={error ? 'true' : undefined}
							aria-describedby={error ? 'history-term-error' : undefined}
						>
							{#if status.current === 'planning' || term.season === ''}
								<option value="">{m.history_form_no_term()}</option>
							{/if}
							{#each TERM_SEASONS as option (option)}
								<option value={option}>{TERM_SEASON_LABELS[option]()}</option>
							{/each}
						</select>
					</label>
					<label class="flex-1">
						<span class="sr-only">{m.history_form_year()}</span>
						<select
							class="min-h-12 w-full rounded-field px-4 text-base disabled:opacity-50"
							bind:value={() => term.year, (year) => field.handleChange({ ...term, year })}
							disabled={term.season === ''}
						>
							{#each yearOptions as option (option)}
								<option value={option}>{option}</option>
							{/each}
						</select>
					</label>
				</div>
				{#if error}
					<p id="history-term-error" class="mt-1 text-sm text-error" role="alert">{error}</p>
				{/if}
			</fieldset>
		{/snippet}
	</form.Field>

	<form.Field name="visibility">
		{#snippet children(field)}
			<fieldset>
				<legend class="text-sm font-semibold">{m.history_form_visibility()}</legend>
				<div class="mt-1.5 grid grid-cols-2 gap-2">
					{#each [{ value: 'private', label: m.history_visibility_private() }, { value: 'visible', label: m.history_form_visible_on_profile() }] as const as option (option.value)}
						<label
							class="flex min-h-12 cursor-pointer items-center justify-center rounded-2xl border-2 border-outline state-layer px-3 text-center font-semibold outline-primary transition-colors duration-150 has-checked:border-primary has-checked:bg-secondary-container has-checked:text-on-secondary-container has-checked:[--state-base:var(--secondary-container)] has-checked:[--state-color:var(--on-secondary-container)] has-focus-visible:outline-2 has-focus-visible:outline-offset-2"
						>
							<input
								type="radio"
								class="sr-only"
								name="history-visibility"
								value={option.value}
								checked={field.state.value === option.value}
								onchange={() => field.handleChange(option.value)}
							/>
							{option.label}
						</label>
					{/each}
				</div>
				<p class="mt-1 text-sm text-on-surface-variant">
					{field.state.value === 'private'
						? m.history_form_private_explanation()
						: m.history_form_visible_explanation()}
				</p>
			</fieldset>
		{/snippet}
	</form.Field>

	<form.Field name="privateNote">
		{#snippet children(field)}
			{@const error = field.state.meta.errors[0]}
			<label class="flex flex-col gap-1">
				<span class="text-sm"
					><span class="font-semibold">{m.history_form_private_note()}</span
					>{m.history_form_private_note_hint()}</span
				>
				<textarea
					class="min-h-24 rounded-field px-4 py-3 text-base"
					bind:value={() => field.state.value, (value) => field.handleChange(value)}
					maxlength={PRIVATE_NOTE_MAX_LENGTH}
					aria-invalid={error ? 'true' : undefined}
					aria-describedby={error ? 'history-note-error' : undefined}></textarea>
				{#if error}
					<p id="history-note-error" class="text-sm text-error" role="alert">
						{error}
					</p>
				{/if}
			</label>
		{/snippet}
	</form.Field>

	{#if requestError}
		<p class="text-sm text-error" role="alert">
			{describeRequestFailure(requestError, m.history_form_save_failed)}
		</p>
	{/if}

	<div class="flex flex-wrap items-center gap-2">
		<!-- On phones the dialog header carries Save, and its close button cancels. -->
		<Button variant="filled" type="submit" class="max-tablet:hidden" disabled={isBusy}
			>{saveMutation.isPending ? m.common_saving() : m.common_save()}</Button
		>
		<Button variant="outlined" class="max-tablet:hidden" onclick={() => onDone('cancelled')}
			>{m.common_cancel()}</Button
		>
		{#if editedEntry}
			<span class="flex-1"></span>
			<AlertDialog.Root bind:open={isConfirmingDelete}>
				<AlertDialog.Trigger type="button" class={buttonVariants({ variant: 'destructive-text' })}
					>{m.history_form_delete_entry()}</AlertDialog.Trigger
				>
				<AlertDialog.Content onOpenAutoFocus={focusWhenDialogOpens(() => keepEntryButton)}>
					<AlertDialog.Header>
						<AlertDialog.Title>{m.history_form_delete_confirm()}</AlertDialog.Title>
					</AlertDialog.Header>
					<AlertDialog.Footer>
						<!-- Cancel takes focus when the dialog opens, so Enter never deletes by accident. -->
						<AlertDialog.Cancel bind:ref={keepEntryButton}
							>{m.history_form_keep()}</AlertDialog.Cancel
						>
						<AlertDialog.Action
							variant="destructive"
							disabled={isBusy}
							onclick={() => deleteMutation.mutate(editedEntry.id)}
							>{m.common_delete()}</AlertDialog.Action
						>
					</AlertDialog.Footer>
				</AlertDialog.Content>
			</AlertDialog.Root>
		{/if}
	</div>
</form>

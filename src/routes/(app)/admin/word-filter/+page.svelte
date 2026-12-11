<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import { FormActionSubmission } from '#lib/client/FormActionSubmission.svelte.ts';
	import { describeErrorCode } from '#lib/client/ErrorPresentation.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import {
		PROFANITY_TERM_MAX_LENGTH,
		type ProfanityTermKind
	} from '#lib/contracts/ProfanityTermContract.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const adminFormSubmission = new FormActionSubmission({ updateOptions: { reset: true } });

	const dateFormatter = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium' });

	const termSections: {
		kind: ProfanityTermKind;
		heading: () => string;
		hint: () => string;
		addLabel: () => string;
		emptyText: () => string;
	}[] = [
		{
			kind: 'blocked',
			heading: m.admin_word_filter_blocked_heading,
			hint: m.admin_word_filter_blocked_hint,
			addLabel: m.admin_word_filter_add_blocked,
			emptyText: m.admin_word_filter_blocked_empty
		},
		{
			kind: 'allowed',
			heading: m.admin_word_filter_allowed_heading,
			hint: m.admin_word_filter_allowed_hint,
			addLabel: m.admin_word_filter_add_allowed,
			emptyText: m.admin_word_filter_allowed_empty
		}
	];
</script>

<svelte:head><title>{m.admin_section_word_filter()}</title></svelte:head>

<h1 class="text-headline font-bold">{m.admin_section_word_filter()}</h1>
<p class="mt-2 max-w-prose text-sm text-on-surface-variant">
	{m.admin_word_filter_explanation()}
</p>
{#if adminFormSubmission.failureMessage}
	<p class="mt-4 text-sm text-error" role="alert">{adminFormSubmission.failureMessage}</p>
{/if}
{#if adminFormSubmission.canShowResult && form?.removeError}
	<p class="mt-4 text-sm text-error" role="alert">{describeErrorCode(form.removeError)}</p>
{/if}
{#if adminFormSubmission.canShowResult && form?.removedText}
	<p class="mt-4 text-sm" role="status">
		{m.admin_word_filter_removed({ text: form.removedText })}
	</p>
{/if}

{#each termSections as section (section.kind)}
	{@const addError =
		adminFormSubmission.canShowResult && form?.addError && form.kind === section.kind
			? form.addError
			: null}
	{@const terms = data.terms.filter((term) => term.kind === section.kind)}
	<section aria-labelledby="{section.kind}-terms-heading" class="mt-8">
		<h2 id="{section.kind}-terms-heading" class="text-lg font-semibold">{section.heading()}</h2>
		<p id="{section.kind}-terms-hint" class="text-sm text-on-surface-variant">{section.hint()}</p>
		<form
			method="POST"
			action="?/add"
			use:enhance={adminFormSubmission.submit}
			class="mt-3 flex flex-wrap items-end gap-2"
		>
			<input type="hidden" name="kind" value={section.kind} />
			<label class="flex flex-col text-sm">
				{m.admin_word_filter_word_label()}
				<input
					name="text"
					required
					maxlength={PROFANITY_TERM_MAX_LENGTH}
					autocomplete="off"
					autocapitalize="none"
					spellcheck="false"
					value={form?.addError && form.kind === section.kind ? (form?.text ?? '') : ''}
					aria-invalid={addError ? 'true' : undefined}
					aria-describedby={addError
						? `${section.kind}-terms-hint ${section.kind}-terms-error`
						: `${section.kind}-terms-hint`}
					class="mt-1 min-h-11 rounded-field px-3 text-base"
				/>
			</label>
			<Button type="submit" disabled={adminFormSubmission.isPending} variant="filled" size="compact"
				>{section.addLabel()}</Button
			>
		</form>
		{#if addError}
			<p id="{section.kind}-terms-error" class="mt-2 text-sm text-error" role="alert">
				{describeErrorCode(addError)}
			</p>
		{/if}
		{#if adminFormSubmission.canShowResult && form?.addedTerm?.kind === section.kind}
			<p class="mt-2 text-sm" role="status">
				{m.admin_word_filter_added({ text: form.addedTerm.text })}
			</p>
		{/if}
		<ul class="mt-3 divide-y rounded-card border bg-surface text-sm">
			{#each terms as term (term.id)}
				<li class="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
					<span class="min-w-0 flex-1 font-semibold break-words">{term.text}</span>
					<span class="text-on-surface-variant">
						{m.admin_word_filter_added_on({ date: dateFormatter.format(new Date(term.createdAt)) })}
					</span>
					<form method="POST" action="?/remove" use:enhance={adminFormSubmission.submit}>
						<input type="hidden" name="termId" value={term.id} />
						<Button
							type="submit"
							disabled={adminFormSubmission.isPending}
							variant="destructive-text"
							size="compact"
							aria-label={m.admin_word_filter_remove_label({ text: term.text })}
							>{m.admin_word_filter_remove()}</Button
						>
					</form>
				</li>
			{:else}
				<li class="px-4 py-3 text-on-surface-variant">{section.emptyText()}</li>
			{/each}
		</ul>
	</section>
{/each}

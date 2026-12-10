<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import LanguagePicker from '#lib/components/LanguagePicker.svelte';
	import { describeErrorCode } from '#lib/client/ErrorPresentation.ts';
	import { FormActionSubmission } from '#lib/client/FormActionSubmission.svelte.ts';
	import { getKeyboardShortcutsDialogOpener } from '#lib/client/hotkeys/KeyboardShortcutsDialogContext.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const mediaLinkVisibilitySubmission = new FormActionSubmission();
	const keyboardShortcutsDialog = getKeyboardShortcutsDialogOpener();

	// Rows sit in a rounded, clipped list, so their focus ring is drawn inside the row.
	const ROW = 'flex min-h-16 items-center justify-between gap-4 px-4 py-3';
	const ROW_BUTTON = `${ROW} w-full text-left transition-colors duration-150 state-layer focus-visible:-outline-offset-2 disabled:cursor-wait disabled:opacity-60`;
</script>

<svelte:head><title>{m.profile_section_preferences()}</title></svelte:head>

<main class="mx-auto max-w-3xl px-4 py-6 desktop:py-8">
	<h1 class="text-headline font-bold">{m.profile_section_preferences()}</h1>

	<section class="mt-6">
		<ul class="divide-y overflow-hidden rounded-card border bg-surface">
			<!-- Wraps, so the picker drops below its label when text is enlarged instead of being cut off. -->
			<li class="{ROW} flex-wrap">
				<span class="font-semibold" aria-hidden="true">{m.profile_language()}</span>
				<LanguagePicker isLabelVisible={false} />
			</li>
		</ul>
		<p class="mt-2 px-1 text-sm text-on-surface-variant">{m.profile_language_explanation()}</p>
		<ul class="mt-4 overflow-hidden rounded-card border bg-surface">
			<li class="px-4 py-3">
				<form
					method="POST"
					action="?/updateMediaLinkVisibility"
					class="flex min-h-10 items-center justify-between gap-4"
					use:enhance={mediaLinkVisibilitySubmission.submit}
				>
					<div class="min-w-0">
						<p class="font-semibold">{m.settings_media_links()}</p>
						<p class="text-sm text-on-surface-variant">
							{data.profile.showsMediaLinks
								? m.settings_media_links_shown()
								: m.settings_media_links_hidden()}
						</p>
					</div>
					<Button
						variant="outlined"
						size="compact"
						class="shrink-0"
						type="submit"
						name="showsMediaLinks"
						value={data.profile.showsMediaLinks ? 'false' : 'true'}
						disabled={mediaLinkVisibilitySubmission.isPending}
						>{data.profile.showsMediaLinks
							? m.settings_media_links_hide()
							: m.settings_media_links_show()}</Button
					>
				</form>
				{#if mediaLinkVisibilitySubmission.failureMessage}
					<p class="mt-2 text-sm text-error" role="alert">
						{mediaLinkVisibilitySubmission.failureMessage}
					</p>
				{:else if form?.mediaLinkVisibilityError}
					<p class="mt-2 text-sm text-error" role="alert">
						{describeErrorCode(form.mediaLinkVisibilityError)}
					</p>
				{:else if form?.mediaLinkVisibilitySaved}
					<p class="mt-2 text-sm text-on-surface-variant" role="status">{m.common_saved()}</p>
				{/if}
			</li>
		</ul>
		<ul class="mt-4 overflow-hidden rounded-card border bg-surface">
			<li>
				<button type="button" class={ROW_BUTTON} onclick={keyboardShortcutsDialog.open}>
					<span class="min-w-0">
						<span class="block font-semibold">{m.settings_keyboard_shortcuts()}</span>
						<span class="block text-sm text-on-surface-variant"
							>{m.settings_keyboard_shortcuts_hint()}</span
						>
					</span>
					<ChevronRight size={20} class="shrink-0 text-on-surface-variant" aria-hidden="true" />
				</button>
			</li>
		</ul>
	</section>
</main>

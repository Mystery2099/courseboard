<script lang="ts">
	import { createQuery } from '@tanstack/svelte-query';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { SearchApiClient, searchQueryKeys } from '#lib/client/search/SearchApiClient.ts';
	import { toCourseCodePrefix } from '#lib/contracts/SearchContract.ts';

	const TYPING_PAUSE_MILLISECONDS = 200;

	let {
		field,
		institutionId
	}: {
		/** The search field whose text is completed. */
		field: HTMLInputElement | null;
		/** The school the search is limited to; empty for every school. */
		institutionId: string;
	} = $props();

	const listId = $props.id();
	/** The typed course-code prefix, normalized, or empty when there is none or the list was dismissed. */
	let typedPrefix = $state('');
	let requestedPrefix = $state('');
	/** -1 until an option is chosen with the arrow keys, so Enter still searches for the text. */
	let activeIndex = $state(-1);

	const suggestionsQuery = createQuery(() => ({
		queryKey: searchQueryKeys.courseSuggestions(requestedPrefix, institutionId),
		queryFn: () => SearchApiClient.suggestCourses(requestedPrefix, institutionId),
		enabled: requestedPrefix.length > 0,
		staleTime: 60_000,
		// A refused or failed suggestion leaves the search itself working, so it isn't asked again.
		retry: false
	}));
	const suggestions = $derived(
		typedPrefix && requestedPrefix === typedPrefix ? (suggestionsQuery.data ?? []) : []
	);
	const isOpen = $derived(suggestions.length > 0);
	const highlightedIndex = $derived(Math.min(activeIndex, suggestions.length - 1));
	const optionId = (index: number) => `${listId}-option-${index}`;

	// Waits for a pause in typing before asking the server.
	$effect(() => {
		const prefix = typedPrefix;
		const timer = setTimeout(() => (requestedPrefix = prefix), TYPING_PAUSE_MILLISECONDS);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		if (!field) return;
		field.setAttribute('role', 'combobox');
		field.setAttribute('aria-autocomplete', 'list');
		field.setAttribute('aria-expanded', String(isOpen));
		if (isOpen) {
			field.setAttribute('aria-controls', listId);
		} else {
			field.removeAttribute('aria-controls');
		}
		if (isOpen && highlightedIndex >= 0) {
			field.setAttribute('aria-activedescendant', optionId(highlightedIndex));
		} else {
			field.removeAttribute('aria-activedescendant');
		}
	});

	// The field stays on the page in the Posts and People scopes, which don't complete anything.
	$effect(() => {
		const searchField = field;
		return () => {
			for (const name of [
				'role',
				'aria-autocomplete',
				'aria-expanded',
				'aria-controls',
				'aria-activedescendant'
			]) {
				searchField?.removeAttribute(name);
			}
		};
	});

	// Back and Forward change the field's text without an input event.
	afterNavigate(() => {
		typedPrefix = '';
		activeIndex = -1;
	});

	$effect(() => {
		const searchField = field;
		if (!searchField) return;
		const updatePrefix = () => {
			typedPrefix = toCourseCodePrefix(searchField.value) ?? '';
			activeIndex = -1;
		};
		const close = () => {
			typedPrefix = '';
			activeIndex = -1;
		};
		// A field removed while focused blurs mid-render, where Svelte forbids state changes.
		const closeAfterBlur = () => queueMicrotask(close);
		const handleKeydown = (event: KeyboardEvent) => {
			if (!isOpen || event.isComposing) return;
			if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
				event.preventDefault();
				const count = suggestions.length;
				activeIndex =
					event.key === 'ArrowDown'
						? (highlightedIndex + 1) % count
						: highlightedIndex <= 0
							? count - 1
							: highlightedIndex - 1;
			} else if (event.key === 'Enter' && highlightedIndex >= 0) {
				event.preventDefault();
				open(suggestions[highlightedIndex].id);
			} else if (event.key === 'Escape') {
				// Closes the list without clearing the search field.
				event.preventDefault();
				close();
			} else if (event.key === 'Tab') {
				close();
			}
		};
		const listeners = new AbortController();
		const { signal } = listeners;
		searchField.addEventListener('input', updatePrefix, { signal });
		searchField.addEventListener('keydown', handleKeydown, { signal });
		searchField.addEventListener('blur', closeAfterBlur, { signal });
		searchField.form?.addEventListener('submit', close, { signal });
		return () => listeners.abort();
	});

	$effect(() => {
		if (highlightedIndex >= 0) {
			// Focus stays in the field, so the browser won't scroll the highlighted option itself.
			document.getElementById(optionId(highlightedIndex))?.scrollIntoView({ block: 'nearest' });
		}
	});

	function open(courseId: string) {
		typedPrefix = '';
		activeIndex = -1;
		void goto(resolve('/(app)/courses/[courseId]', { courseId }));
	}
</script>

<p class="sr-only" aria-live="polite">
	{isOpen ? m.search_course_suggestions_available({ count: suggestions.length }) : ''}
</p>
{#if isOpen}
	<ul
		id={listId}
		role="listbox"
		aria-label={m.search_course_suggestions_label()}
		class="absolute inset-x-0 top-full z-50 mt-1 max-h-80 overflow-y-auto rounded-2xl border bg-surface py-1 shadow-floating"
	>
		{#each suggestions as course, index (course.id)}
			<!-- The field keeps focus and handles the keyboard; a pointer picks directly. -->
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<li
				id={optionId(index)}
				role="option"
				aria-selected={index === highlightedIndex}
				class={[
					'flex min-h-11 cursor-pointer flex-col justify-center px-5 py-2',
					index === highlightedIndex && 'bg-secondary-container text-on-secondary-container'
				]}
				onpointerdown={(event) => event.preventDefault()}
				onclick={() => open(course.id)}
			>
				<span class="font-mono text-sm font-semibold">{course.code} · {course.institutionName}</span
				>
				<span class="truncate">{course.title}</span>
			</li>
		{/each}
	</ul>
{/if}

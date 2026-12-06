import type { Attachment } from 'svelte/attachments';

/** Focuses the element as soon as it is added to the page, unless `shouldFocus` is false. */
export function focusOnMount(shouldFocus = true): Attachment<HTMLElement> {
	return (element) => {
		if (shouldFocus) element.focus();
	};
}

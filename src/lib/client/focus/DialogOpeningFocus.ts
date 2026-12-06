/**
 * An `onOpenAutoFocus` handler that focuses the given control instead of the dialog's first one,
 * such as a confirmation's choice to keep what it would remove.
 */
export function focusWhenDialogOpens(
	control: () => HTMLElement | null | undefined
): (event: Event) => void {
	return (event) => {
		event.preventDefault();
		control()?.focus();
	};
}

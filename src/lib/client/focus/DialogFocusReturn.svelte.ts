/**
 * Returns focus on close to whatever had it when the dialog opened. Bits UI does this only for a
 * `Dialog.Trigger`, so a dialog opened from an ordinary button or a shortcut needs it. Create it
 * while the component initializes and pass `restore` as the content's `onCloseAutoFocus`.
 */
export class DialogFocusReturn {
	private returnFocusTo: HTMLElement | null = null;

	constructor(isOpen: () => boolean) {
		$effect.pre(() => {
			if (isOpen() && document.activeElement instanceof HTMLElement) {
				this.returnFocusTo = document.activeElement;
			}
		});
	}

	readonly restore = (event: Event): void => {
		if (!this.returnFocusTo?.isConnected) return;
		event.preventDefault();
		this.returnFocusTo.focus();
	};
}

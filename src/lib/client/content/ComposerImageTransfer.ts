import type { Attachment } from 'svelte/attachments';
import type { ComposerImageUploads } from './ComposerImageUploads.svelte.ts';

/** Set on the composer while files are dragged over it, for styling the drop target. */
export const DRAGGING_FILES_ATTRIBUTE = 'data-dragging-files';

/**
 * Lets images be pasted or dropped anywhere in a composer, as in chat apps. Text pastes and drags
 * that carry no files behave as they always do.
 */
export function acceptPastedAndDroppedImages(
	uploads: ComposerImageUploads
): Attachment<HTMLElement> {
	return (composer) => {
		const showDropTarget = (event: DragEvent) => {
			if (!event.dataTransfer?.types.includes('Files')) return;
			event.preventDefault();
			composer.setAttribute(DRAGGING_FILES_ATTRIBUTE, '');
		};
		const hideDropTarget = (event: DragEvent) => {
			if (!composer.contains(event.relatedTarget as Node | null)) {
				composer.removeAttribute(DRAGGING_FILES_ATTRIBUTE);
			}
		};
		const dropImages = (event: DragEvent) => {
			if (!event.dataTransfer?.types.includes('Files')) return;
			event.preventDefault();
			composer.removeAttribute(DRAGGING_FILES_ATTRIBUTE);
			uploads.addFromTransfer(event.dataTransfer);
		};
		const pasteImages = (event: ClipboardEvent) => uploads.addFromPaste(event);

		composer.addEventListener('dragover', showDropTarget);
		composer.addEventListener('dragleave', hideDropTarget);
		composer.addEventListener('drop', dropImages);
		composer.addEventListener('paste', pasteImages);
		return () => {
			composer.removeEventListener('dragover', showDropTarget);
			composer.removeEventListener('dragleave', hideDropTarget);
			composer.removeEventListener('drop', dropImages);
			composer.removeEventListener('paste', pasteImages);
		};
	};
}

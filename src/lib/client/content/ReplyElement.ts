import { ScrollTargetReveal } from '#lib/client/navigation/ScrollTargetReveal.ts';

/** Finds a reply's card on the page by the id `ReplyCard` gives it. */
export class ReplyElement {
	static elementId(replyId: string): string {
		return `reply-${replyId}`;
	}

	/** The body field of the reply's editor, while its author edits it. */
	static editorFieldId(replyId: string): string {
		return `reply-${replyId}-editor`;
	}

	static find(replyId: string): HTMLElement | null {
		return document.getElementById(ReplyElement.elementId(replyId));
	}

	static isRendered(replyId: string): boolean {
		return ReplyElement.find(replyId) !== null;
	}

	/** Scrolls to the reply and highlights it, moving focus there unless told not to. */
	static reveal(replyId: string, moveFocus = true): void {
		const replyElement = ReplyElement.find(replyId);
		if (replyElement) ScrollTargetReveal.reveal(replyElement, { moveFocus });
	}
}

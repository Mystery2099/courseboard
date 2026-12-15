import type { AccountLocalStorage } from '#lib/client/AccountLocalStorage.ts';

/** What a composer holds. Replies leave the title empty. */
export interface ComposerDraftText {
	title: string;
	bodyMarkdown: string;
}

/** Something a draft is written for: a thread, one reply branch, or a new post in a channel. */
export class ComposerDraftTarget {
	private constructor(readonly key: string) {}

	static threadReply(postId: string): ComposerDraftTarget {
		return new ComposerDraftTarget(`draft:reply:${postId}`);
	}

	static branchReply(postId: string, parentReplyId: string): ComposerDraftTarget {
		return new ComposerDraftTarget(`draft:reply:${postId}:${parentReplyId}`);
	}

	static newPost(courseId: string, threadKind: string): ComposerDraftTarget {
		return new ComposerDraftTarget(`draft:post:${courseId}:${threadKind}`);
	}

	static postEdit(postId: string): ComposerDraftTarget {
		return new ComposerDraftTarget(`draft:edit:post:${postId}`);
	}

	static replyEdit(replyId: string): ComposerDraftTarget {
		return new ComposerDraftTarget(`draft:edit:reply:${replyId}`);
	}
}

function parseDraftText(value: unknown): ComposerDraftText | null {
	if (typeof value !== 'object' || value === null) return null;
	const { title, bodyMarkdown } = value as Record<string, unknown>;
	if (typeof title !== 'string' || typeof bodyMarkdown !== 'string') return null;
	return { title, bodyMarkdown };
}

function isSameText(first: ComposerDraftText, second: ComposerDraftText): boolean {
	return first.title === second.title && first.bodyMarkdown === second.bodyMarkdown;
}

function isBlank(text: ComposerDraftText): boolean {
	return text.title.trim() === '' && text.bodyMarkdown.trim() === '';
}

/**
 * A composer's text, saved on every change so it survives leaving the page or the browser closing
 * a background tab. When storage fails it is kept in memory until the tab closes or the account
 * changes.
 */
export class ComposerDraft {
	private titleText = $state('');
	private bodyMarkdownText = $state('');
	/** The saved content an edit last started from. */
	private editingStartText: ComposerDraftText | null = null;

	constructor(
		private readonly storage: AccountLocalStorage,
		private readonly accountId: string | null,
		private readonly target: ComposerDraftTarget
	) {
		const storedText = accountId ? parseDraftText(storage.read(accountId, target.key)) : null;
		this.titleText = storedText?.title ?? '';
		this.bodyMarkdownText = storedText?.bodyMarkdown ?? '';
	}

	get title(): string {
		return this.titleText;
	}

	set title(title: string) {
		this.titleText = title;
		this.save();
	}

	get bodyMarkdown(): string {
		return this.bodyMarkdownText;
	}

	set bodyMarkdown(bodyMarkdown: string) {
		this.bodyMarkdownText = bodyMarkdown;
		this.save();
	}

	/**
	 * Takes up what another tab saved under this draft's key, without writing it back. A change to
	 * any other key leaves the draft alone, including text kept only in memory because storage failed.
	 */
	reloadIfChanged(changedStorageKey: string | null): void {
		if (this.accountId === null) return;
		const storageKey = this.storage.storageKey(this.accountId, this.target.key);
		// A null key comes only from clearing all of storage, which this app never does.
		if (changedStorageKey !== storageKey) return;
		const storedValue = this.storage.read(this.accountId, this.target.key);
		if (storedValue === undefined) return;
		const storedText = parseDraftText(storedValue);
		// Another tab saved or dropped this edit. The text here stays instead of going blank, but
		// counts as unchanged, so reopening starts from the saved content.
		if (!storedText && this.editingStartText !== null) {
			this.editingStartText = { title: this.titleText, bodyMarkdown: this.bodyMarkdownText };
			return;
		}
		this.titleText = storedText?.title ?? '';
		this.bodyMarkdownText = storedText?.bodyMarkdown ?? '';
	}

	/**
	 * Starts an edit from the saved content unless unsaved changes are kept. The text is stored only
	 * once it is changed, so an edit opened and left alone keeps no draft.
	 */
	startEditing(savedText: ComposerDraftText): void {
		const currentText = { title: this.titleText, bodyMarkdown: this.bodyMarkdownText };
		// Changes kept only in memory, because storage failed, count as unsaved changes too.
		const hasChangesInMemory =
			this.editingStartText !== null && !isSameText(currentText, this.editingStartText);
		const keepsCurrentText =
			this.storedTextExists() || (hasChangesInMemory && !isBlank(currentText));
		this.editingStartText = savedText;
		if (keepsCurrentText) return;
		this.titleText = savedText.title;
		this.bodyMarkdownText = savedText.bodyMarkdown;
	}

	/**
	 * Marks the sent edit as the saved content, keeping the text shown, so an editor reopened while
	 * the save was out doesn't go blank. Text changed since, here or in another tab, stays a draft.
	 */
	markSaved(sentText: ComposerDraftText): void {
		if (!isSameText({ title: this.titleText, bodyMarkdown: this.bodyMarkdownText }, sentText)) {
			return;
		}
		this.editingStartText = sentText;
		const storedText = this.accountId
			? parseDraftText(this.storage.read(this.accountId, this.target.key))
			: null;
		if (storedText && !isSameText(storedText, sentText)) {
			this.titleText = storedText.title;
			this.bodyMarkdownText = storedText.bodyMarkdown;
		} else {
			this.save();
		}
	}

	clear(): void {
		this.titleText = '';
		this.bodyMarkdownText = '';
		this.save();
	}

	/**
	 * Clears the sent text unless it was edited since. When another tab saved newer text, that text
	 * is kept and shown here instead.
	 */
	clearIfUnchanged(sentText: ComposerDraftText): void {
		if (!isSameText({ title: this.titleText, bodyMarkdown: this.bodyMarkdownText }, sentText)) {
			return;
		}
		const storedText = this.accountId
			? parseDraftText(this.storage.read(this.accountId, this.target.key))
			: null;
		if (storedText && !isSameText(storedText, sentText)) {
			this.titleText = storedText.title;
			this.bodyMarkdownText = storedText.bodyMarkdown;
		} else {
			this.clear();
		}
	}

	private storedTextExists(): boolean {
		return (
			this.accountId !== null &&
			parseDraftText(this.storage.read(this.accountId, this.target.key)) !== null
		);
	}

	private save(): void {
		if (this.accountId === null) return;
		const currentText = { title: this.titleText, bodyMarkdown: this.bodyMarkdownText };
		// An edit changed back to the saved content keeps no draft, so it reopens from newer saves.
		const matchesSavedContent =
			this.editingStartText !== null && isSameText(currentText, this.editingStartText);
		if (isBlank(currentText) || matchesSavedContent) {
			this.storage.remove(this.accountId, this.target.key);
		} else {
			this.storage.write(this.accountId, this.target.key, {
				title: this.titleText,
				bodyMarkdown: this.bodyMarkdownText
			});
		}
	}
}

/**
 * Opens the signed-in account's drafts. Opening the same target again returns the same draft, so
 * every composer for it shows the same text and nothing typed is lost if storage fails.
 */
export class ComposerDrafts {
	private openDrafts: Record<string, ComposerDraft> = {};
	private openDraftsAccountId: string | null = null;

	constructor(
		private readonly storage: AccountLocalStorage,
		private readonly resolveAccountId: () => string | null
	) {}

	/** Drops drafts held in memory for any other account, as a sign-out or switch already did on disk. */
	forgetOpenDraftsUnlessAccount(accountId: string | null): void {
		if (accountId === this.openDraftsAccountId) return;
		this.openDrafts = {};
		this.openDraftsAccountId = accountId;
	}

	/** Called when another tab changed storage, so a draft it published or edited isn't stale here. */
	reloadOpenDrafts(changedStorageKey: string | null): void {
		for (const draft of Object.values(this.openDrafts)) draft.reloadIfChanged(changedStorageKey);
	}

	/** Reads the account reactively, so a derived that opens a draft reopens it for a new account. */
	open(target: ComposerDraftTarget): ComposerDraft {
		const accountId = this.resolveAccountId();
		if (accountId !== this.openDraftsAccountId) {
			this.openDrafts = {};
			this.openDraftsAccountId = accountId;
		}
		this.openDrafts[target.key] ??= new ComposerDraft(this.storage, accountId, target);
		return this.openDrafts[target.key];
	}
}

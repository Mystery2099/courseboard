import { onDestroy, tick } from 'svelte';
import { page } from '$app/state';
import { m } from '#lib/paraglide/messages.js';
import Trash from 'lucide-svelte/icons/trash-2';
import CircleCheck from 'lucide-svelte/icons/circle-check';
import CircleX from 'lucide-svelte/icons/circle-x';
import Copy from 'lucide-svelte/icons/copy';
import Pencil from 'lucide-svelte/icons/pencil';
import LinkIcon from 'lucide-svelte/icons/link';
import ReplyIcon from 'lucide-svelte/icons/reply';
import { LINKED_REPLY_QUERY_PARAMETER, type ReplyResponse } from '#lib/contracts/PostContract.ts';
import type { ReplyAction } from './ReplyAction.ts';
import { ReplyElement } from './ReplyElement.ts';
import type { ThreadPostLoader } from './ThreadPostLoader.svelte.ts';
import type { ThreadReplyComposers } from './ThreadReplyComposers.svelte.ts';
import type { ThreadReplyLoader } from './ThreadReplyLoader.svelte.ts';

/** Accepting an answer, which the thread's moderation runs. */
export interface AcceptedReplyControl {
	readonly isPending: boolean;
	setAcceptedReply(replyId: string | null): void;
}

/** Editing a reply in place, which the thread tracks. */
export interface ReplyEditingControl {
	startEditing(replyId: string): void;
}

/**
 * The actions each reply's menu offers, and the notice a copy leaves on its reply. Create it while
 * a component initializes, since it clears its notice timer when that component is destroyed.
 */
export class ThreadReplyActions {
	copyNotice = $state<{ replyId: string; message: string } | null>(null);

	#copyNoticeTimer: ReturnType<typeof setTimeout> | undefined;

	/** `threadPath` is the thread's resolved path, which a reply's link adds its id to. */
	constructor(
		private readonly postLoader: ThreadPostLoader,
		private readonly replyLoader: ThreadReplyLoader,
		private readonly composers: ThreadReplyComposers,
		private readonly acceptedReply: AcceptedReplyControl,
		private readonly replyEditing: ReplyEditingControl,
		private readonly threadPath: () => string,
		private readonly deletion: { readonly isPending: boolean; confirm(id: string): void }
	) {
		onDestroy(() => clearTimeout(this.#copyNoticeTimer));
	}

	actionsFor(reply: ReplyResponse): ReplyAction[] {
		if (reply.isDeleted || this.replyLoader.isDeleted(reply.id)) return [];
		const post = this.postLoader.post;
		const actions: ReplyAction[] = [];
		// Answers go in the reply's branch, so one whose branch isn't loaded yet can't be answered.
		const canReply = !this.replyLoader.isUnderHiddenBranch(reply.parentReplyId);
		if (
			canReply &&
			!this.replyLoader.parentReplyOf(reply)?.isDeleted &&
			this.postLoader.acceptsReplies
		) {
			actions.push({
				id: 'reply',
				label: m.common_reply(),
				icon: ReplyIcon,
				run: () => this.composers.setReplyTarget(reply),
				moveFocus: () => this.composers.focusReplyField()
			});
		}
		actions.push({
			id: 'copy-text',
			label: m.thread_copy_reply_text(),
			icon: Copy,
			run: () =>
				void this.#copyFromReply(
					reply,
					reply.bodyMarkdown,
					m.thread_reply_text_copied(),
					m.thread_reply_text_copy_failed()
				)
		});
		actions.push({
			id: 'copy-link',
			label: m.thread_copy_reply_link(),
			icon: LinkIcon,
			run: () =>
				void this.#copyFromReply(
					reply,
					this.#linkTo(reply),
					m.thread_reply_link_copied(),
					m.thread_reply_link_copy_failed()
				)
		});
		// A removed thread can't be changed, but replies under a deleted post's placeholder can.
		if (reply.viewerPermissions.canEdit && !this.postLoader.isRemoved) {
			actions.push({
				id: 'edit',
				label: m.thread_edit_reply(),
				icon: Pencil,
				run: () => this.replyEditing.startEditing(reply.id),
				moveFocus: () =>
					void tick().then(() =>
						document.getElementById(ReplyElement.editorFieldId(reply.id))?.focus()
					)
			});
		}
		if (post.viewerPermissions.canChooseAcceptedReply && !this.postLoader.isClosed) {
			const isAccepted = reply.id === post.acceptedReplyId;
			actions.push({
				id: 'accept-answer',
				label: isAccepted ? m.thread_clear_accepted_answer() : m.thread_accept_answer(),
				icon: isAccepted ? CircleX : CircleCheck,
				disabled: this.acceptedReply.isPending,
				run: () => this.acceptedReply.setAcceptedReply(isAccepted ? null : reply.id)
			});
		}
		if (reply.viewerPermissions.canDelete) {
			actions.push({
				id: 'delete-reply',
				label: m.thread_delete_reply(),
				icon: Trash,
				disabled: this.deletion.isPending,
				run: () => this.deletion.confirm(reply.id)
			});
		}
		return actions;
	}

	/** The thread's address with the reply as a query parameter, which the server loads it by. */
	#linkTo(reply: ReplyResponse): string {
		// Reply ids are hexadecimal, so they need no escaping.
		return `${page.url.origin}${this.threadPath()}?${LINKED_REPLY_QUERY_PARAMETER}=${reply.id}#${ReplyElement.elementId(reply.id)}`;
	}

	async #copyFromReply(
		reply: ReplyResponse,
		text: string,
		copiedMessage: string,
		failedMessage: string
	): Promise<void> {
		let message: string;
		try {
			await navigator.clipboard.writeText(text);
			message = copiedMessage;
		} catch {
			message = failedMessage;
		}
		clearTimeout(this.#copyNoticeTimer);
		this.copyNotice = { replyId: reply.id, message };
		this.#copyNoticeTimer = setTimeout(() => (this.copyNotice = null), 3000);
	}
}

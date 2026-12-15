import { createContext } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import type { QueryClient } from '@tanstack/svelte-query';
import type { ReplyDeletedEvent } from '#lib/contracts/RealtimeContract.ts';
import { profileActivityQueryKeys } from '#lib/client/profile/ProfileActivityApiClient.ts';
import { mentionQueryKeys } from './MentionApiClient.ts';
import { postQueryKeys } from './PostApiClient.ts';
import { reactionQueryKeys } from './ReactionApiClient.ts';

/** An older page, linked branch or submission response must never undo a confirmed deletion. */
export class ReplyDeletions {
	readonly ids = new SvelteSet<string>();
	constructor(private readonly queries: QueryClient) {}
	record({ courseId, postId, replyId }: ReplyDeletedEvent): void {
		if (this.ids.has(replyId)) return;
		this.ids.add(replyId);
		// The placeholder is already visible. Refetching pages would reveal replies waiting behind a notice.
		void this.queries.invalidateQueries({
			queryKey: postQueryKeys.replies(postId),
			type: 'inactive',
			refetchType: 'none'
		});
		for (const queryKey of [
			postQueryKeys.detail(postId),
			postQueryKeys.lists(courseId),
			reactionQueryKeys.thread(postId),
			mentionQueryKeys.list(),
			profileActivityQueryKeys.all
		]) {
			void this.queries.invalidateQueries({ queryKey });
		}
	}
}
export const [getReplyDeletions, setReplyDeletions] = createContext<ReplyDeletions>();

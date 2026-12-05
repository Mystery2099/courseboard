import { ApiRequest } from '#lib/client/ApiRequest.ts';
import { postQueryKeys } from '#lib/client/content/PostApiClient.ts';
import {
	reactionEndpoints,
	type ReactionEmoji,
	type ThreadReactionsResponse
} from '#lib/contracts/ReactionContract.ts';

/** Under `posts`, so the refetch after every course subscription covers reactions too. */
export const reactionQueryKeys = {
	thread: (postId: string) => [...postQueryKeys.all, 'reactions', postId] as const,
	/** The mutation key of a thread's reaction toggles, so pending ones can be shown before they land. */
	toggles: (postId: string) => ['reaction-toggles', postId] as const
};

export class ReactionApiClient {
	static listThreadReactions(postId: string): Promise<ThreadReactionsResponse> {
		return ApiRequest.send(reactionEndpoints.listThreadReactions, { params: { postId } });
	}

	/** `replyId` is null for the post itself. */
	static addReaction(postId: string, replyId: string | null, emoji: ReactionEmoji): Promise<void> {
		return replyId
			? ApiRequest.send(reactionEndpoints.addReplyReaction, { params: { postId, replyId, emoji } })
			: ApiRequest.send(reactionEndpoints.addPostReaction, { params: { postId, emoji } });
	}

	static removeReaction(
		postId: string,
		replyId: string | null,
		emoji: ReactionEmoji
	): Promise<void> {
		return replyId
			? ApiRequest.send(reactionEndpoints.removeReplyReaction, {
					params: { postId, replyId, emoji }
				})
			: ApiRequest.send(reactionEndpoints.removePostReaction, { params: { postId, emoji } });
	}
}

import type { ReactionChangeResult } from '#lib/contracts/ReactionContract.ts';
import { postNotFound } from '#lib/server/http/ApiErrors.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';

export function reactionsNotAllowed(): Response {
	return apiError(409, 'reactions-not-allowed', 'Review threads do not take reactions.');
}

/** Undefined once the change is saved, which the endpoint answers with 204. */
export function toReactionChangeRefusal(result: ReactionChangeResult): Response | undefined {
	switch (result.kind) {
		case 'saved':
			return undefined;
		case 'post-not-found':
			return postNotFound();
		case 'reply-not-found':
			return apiError(404, 'reply-not-found', 'This reply does not belong to the post.');
		case 'reactions-not-allowed':
			return reactionsNotAllowed();
	}
}

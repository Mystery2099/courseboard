import type { RequestErrorCode } from '#lib/contracts/ErrorContract.ts';

export type RateLimitErrorCode = Extract<
	RequestErrorCode,
	| 'too-many-uploads'
	| 'too-many-posts'
	| 'too-many-replies'
	| 'too-many-redemption-attempts'
	| 'too-many-requests'
>;

/** Thrown when someone has used up a rate limit; the API answers 429 with `Retry-After`. */
export class RateLimitExceededError extends Error {
	constructor(
		readonly code: RateLimitErrorCode,
		readonly retryAfterSeconds: number
	) {
		super('Too many requests. Try again later.');
	}
}

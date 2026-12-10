import { FixedWindowRateLimiter } from '#lib/server/limits/FixedWindowRateLimiter.ts';

const HOUR_IN_MILLISECONDS = 60 * 60 * 1000;
/** Questions, discussions, and reviews share one count per author. */
const POSTS_PER_HOUR = 10;
const REPLIES_PER_HOUR = 60;

export const postCreationRateLimiter = new FixedWindowRateLimiter(
	POSTS_PER_HOUR,
	HOUR_IN_MILLISECONDS
);
export const replyCreationRateLimiter = new FixedWindowRateLimiter(
	REPLIES_PER_HOUR,
	HOUR_IN_MILLISECONDS
);

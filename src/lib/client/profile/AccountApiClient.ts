import { ApiRequest, ApiRequestError } from '#lib/client/ApiRequest.ts';

/** The signed-in user's own account. */
export class AccountApiClient {
	private static readonly ALREADY_DELETED_CODES = new Set([
		'user-not-found',
		'not-admitted',
		'unauthenticated'
	]);

	/** An account another tab already deleted, which also ends this session, counts as deleted. */
	static async deleteOwnAccount(): Promise<void> {
		try {
			await ApiRequest.delete('/api/account');
		} catch (cause) {
			if (
				cause instanceof ApiRequestError &&
				AccountApiClient.ALREADY_DELETED_CODES.has(cause.code)
			) {
				return;
			}
			throw cause;
		}
	}
}

import { ApiRequest, ApiRequestError } from '#lib/client/ApiRequest.ts';

/** The signed-in user's own account. */
export class AccountApiClient {
	/** An account another tab already deleted counts as deleted. */
	static async deleteOwnAccount(): Promise<void> {
		try {
			await ApiRequest.delete('/api/account');
		} catch (cause) {
			if (cause instanceof ApiRequestError && cause.code === 'user-not-found') return;
			throw cause;
		}
	}
}

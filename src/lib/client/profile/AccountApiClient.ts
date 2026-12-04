import { ApiRequest } from '#lib/client/ApiRequest.ts';

/** The signed-in user's own account. */
export class AccountApiClient {
	static deleteOwnAccount(): Promise<void> {
		return ApiRequest.delete('/api/account');
	}
}

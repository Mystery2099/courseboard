import { ApiRequest } from '#lib/client/ApiRequest.ts';

/** Administrator-only suspension of a member's account. */
export class AccountSuspensionApiClient {
	static suspend(username: string): Promise<void> {
		return ApiRequest.put(`/api/users/${encodeURIComponent(username)}/suspension`, {});
	}

	static reinstate(username: string): Promise<void> {
		return ApiRequest.delete(`/api/users/${encodeURIComponent(username)}/suspension`);
	}
}

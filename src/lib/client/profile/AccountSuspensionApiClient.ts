import { ApiRequest } from '#lib/client/ApiRequest.ts';
import { userProfileEndpoints } from '#lib/contracts/UserProfileContract.ts';

/** Administrator-only suspension of a member's account. */
export class AccountSuspensionApiClient {
	static suspend(username: string): Promise<void> {
		return ApiRequest.send(userProfileEndpoints.suspendUser, { params: { username } });
	}

	static reinstate(username: string): Promise<void> {
		return ApiRequest.send(userProfileEndpoints.reinstateUser, { params: { username } });
	}
}

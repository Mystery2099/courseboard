import { userProfileEndpoints } from '#lib/contracts/UserProfileContract.ts';
import { userNotFound } from '#lib/server/http/ApiErrors.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { accountSuspensionService } from '#lib/server/users/AccountSuspensionService.ts';

export const { PUT } = ApiRoute.serve(
	userProfileEndpoints.suspendUser,
	'signed-in',
	async ({ actor, params }) => {
		if (!(await accountSuspensionService.setSuspended(params.username, true, actor))) {
			return userNotFound();
		}
	}
);

export const { DELETE } = ApiRoute.serve(
	userProfileEndpoints.reinstateUser,
	'signed-in',
	async ({ actor, params }) => {
		if (!(await accountSuspensionService.setSuspended(params.username, false, actor))) {
			return userNotFound();
		}
	}
);

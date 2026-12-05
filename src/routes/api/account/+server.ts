import { userProfileEndpoints } from '#lib/contracts/UserProfileContract.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { accountDeletionService } from '#lib/server/users/AccountDeletionService.ts';

export const { DELETE } = ApiRoute.serve(
	userProfileEndpoints.deleteOwnAccount,
	'signed-in',
	async ({ actor }) => {
		const isDeleted = await accountDeletionService.deleteOwnAccount(actor);
		if (!isDeleted) return apiError(404, 'user-not-found', 'This account was already deleted.');
	}
);

import { userProfileEndpoints } from '#lib/contracts/UserProfileContract.ts';
import { userNotFound } from '#lib/server/http/ApiErrors.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { userProfileService } from '#lib/server/users/UserProfileService.ts';

export const { GET } = ApiRoute.serve(
	userProfileEndpoints.getPublicProfile,
	'admitted',
	async ({ actor, params }) =>
		(await userProfileService.getPublicProfile(params.username, actor)) ?? userNotFound()
);

import { profileActivityEndpoints } from '#lib/contracts/ProfileActivityContract.ts';
import { profileActivityService } from '#lib/server/content/ProfileActivityService.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { GET } = ApiRoute.serve(
	profileActivityEndpoints.listOwnActivity,
	'admitted',
	({ actor, query }) => profileActivityService.listOwnActivity(query, actor)
);

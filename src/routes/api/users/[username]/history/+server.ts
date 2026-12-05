import { academicHistoryEndpoints } from '#lib/contracts/AcademicHistoryContract.ts';
import { academicHistoryService } from '#lib/server/history/AcademicHistoryService.ts';
import { userNotFound } from '#lib/server/http/ApiErrors.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { GET } = ApiRoute.serve(
	academicHistoryEndpoints.listVisibleEntries,
	'admitted',
	async ({ actor, params }) =>
		(await academicHistoryService.listVisibleEntries(params.username, actor)) ?? userNotFound()
);

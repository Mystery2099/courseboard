import { academicHistoryEndpoints } from '#lib/contracts/AcademicHistoryContract.ts';
import { academicHistoryService } from '#lib/server/history/AcademicHistoryService.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

function entryNotFound(): Response {
	return apiError(404, 'entry-not-found', 'This history entry does not exist.');
}

export const { PUT } = ApiRoute.serve(
	academicHistoryEndpoints.updateEntry,
	'admitted',
	async ({ actor, params, body }) => {
		const result = await academicHistoryService.updateEntry(params.entryId, body, actor);
		switch (result.kind) {
			case 'updated':
				return result.entry;
			case 'entry-not-found':
				return entryNotFound();
			case 'entry-exists':
				return apiError(
					409,
					'entry-exists',
					'This course is already in your history for that term.'
				);
		}
	}
);

export const { DELETE } = ApiRoute.serve(
	academicHistoryEndpoints.deleteEntry,
	'admitted',
	async ({ actor, params }) => {
		if (!(await academicHistoryService.deleteEntry(params.entryId, actor))) return entryNotFound();
	}
);

import { academicHistoryEndpoints } from '#lib/contracts/AcademicHistoryContract.ts';
import { academicHistoryService } from '#lib/server/history/AcademicHistoryService.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { courseNotFound } from '#lib/server/http/ApiErrors.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { GET } = ApiRoute.serve(
	academicHistoryEndpoints.listOwnEntries,
	'admitted',
	({ actor }) => academicHistoryService.listOwnEntries(actor)
);

export const { POST } = ApiRoute.serve(
	academicHistoryEndpoints.createEntry,
	'admitted',
	async ({ actor, body }) => {
		const result = await academicHistoryService.createEntry(body, actor);
		switch (result.kind) {
			case 'created':
				return result.entry;
			case 'course-not-found':
				return courseNotFound();
			case 'entry-limit-reached':
				return apiError(409, 'entry-limit-reached', 'Your history has reached its entry limit.');
			case 'entry-exists':
				return apiError(
					409,
					'entry-exists',
					'This course is already in your history for that term.'
				);
		}
	}
);

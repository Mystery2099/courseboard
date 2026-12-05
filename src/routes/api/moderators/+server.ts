import { moderatorAssignmentEndpoints } from '#lib/contracts/ModeratorAssignmentContract.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { courseNotFound } from '#lib/server/http/ApiErrors.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { courseModeratorService } from '#lib/server/moderation/CourseModeratorService.ts';

export const { GET } = ApiRoute.serve(
	moderatorAssignmentEndpoints.listAssignments,
	'signed-in',
	({ actor }) => courseModeratorService.listAssignments(actor)
);

export const { POST } = ApiRoute.serve(
	moderatorAssignmentEndpoints.assignModerator,
	'administrator',
	async ({ actor, body }) => {
		const result = await courseModeratorService.assignModerator(body, actor);
		switch (result.kind) {
			case 'assigned':
				return result.assignment;
			case 'course-not-found':
				return courseNotFound();
			case 'user-not-found':
				return apiError(404, 'user-not-found', 'No onboarded user has this username.');
		}
	}
);

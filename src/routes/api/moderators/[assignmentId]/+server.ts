import { moderatorAssignmentEndpoints } from '#lib/contracts/ModeratorAssignmentContract.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { courseModeratorService } from '#lib/server/moderation/CourseModeratorService.ts';

export const { DELETE } = ApiRoute.serve(
	moderatorAssignmentEndpoints.removeAssignment,
	'administrator',
	async ({ actor, params }) => {
		if (!(await courseModeratorService.removeAssignment(params.assignmentId, actor))) {
			return apiError(
				404,
				'moderator-assignment-not-found',
				'This moderator assignment no longer exists.'
			);
		}
	}
);

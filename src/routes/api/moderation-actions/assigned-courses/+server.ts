import { moderationEndpoints } from '#lib/contracts/ModerationContract.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { moderationLogService } from '#lib/server/moderation/ModerationLogService.ts';

export const { GET } = ApiRoute.serve(
	moderationEndpoints.listAssignedCourseModerationActions,
	'admitted',
	({ actor, query }) => moderationLogService.listAssignedCourseActions(query, actor)
);

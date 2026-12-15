import { ObjectId } from 'mongodb';
import {
	COURSE_SUGGESTION_LIMIT,
	toCourseCodePrefix,
	type CourseSuggestionListResponse,
	type CourseSuggestionQuery
} from '#lib/contracts/SearchContract.ts';
import { AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import { courseRepository, type CourseRepository } from '#lib/server/catalog/CourseRepository.ts';
import { FixedWindowRateLimiter } from '#lib/server/limits/FixedWindowRateLimiter.ts';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';

const SUGGESTIONS_PER_MINUTE = 180;
const MINUTE_IN_MILLISECONDS = 60_000;

/**
 * Completes course codes while they're typed in the search field, from the same indexed prefix
 * lookup a course-code search uses. Only catalog data is offered, so nothing private can show.
 */
export class CourseSuggestionService {
	constructor(
		private readonly courses: CourseRepository,
		private readonly suggestionsByUser: FixedWindowRateLimiter = new FixedWindowRateLimiter(
			SUGGESTIONS_PER_MINUTE,
			MINUTE_IN_MILLISECONDS
		)
	) {}

	async suggestCourses(
		query: CourseSuggestionQuery,
		actor: ApplicationUser | null
	): Promise<CourseSuggestionListResponse> {
		const user = AccessPolicy.requireAdmittedUser(actor);
		this.suggestionsByUser.acquireOrThrow(user.id, 'too-many-requests');
		const codePrefix = toCourseCodePrefix(query.prefix);
		if (!codePrefix) return { suggestions: [] };

		await DatabaseIndexInitializer.ensureIndexes();
		const institutionId = query.institutionId ? new ObjectId(query.institutionId) : null;
		const rows = await this.courses.searchByCodePrefix(
			codePrefix,
			institutionId,
			0,
			COURSE_SUGGESTION_LIMIT
		);
		return {
			suggestions: rows.map((row) => ({
				id: row._id.toHexString(),
				code: row.code,
				title: row.title,
				institutionName: row.institutionName
			}))
		};
	}
}

export const courseSuggestionService = new CourseSuggestionService(courseRepository);

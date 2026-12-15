import { afterEach, describe, expect, it, vi } from 'vitest';
import { ObjectId } from 'mongodb';
import {
	COURSE_SUGGESTION_LIMIT,
	courseSuggestionQuerySchema
} from '#lib/contracts/SearchContract.ts';
import { AccessDeniedError } from '#lib/server/access/AccessPolicy.ts';
import { CourseRepository } from '#lib/server/catalog/CourseRepository.ts';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { CourseSuggestionService } from './CourseSuggestionService.ts';

const searcher: ApplicationUser = {
	id: new ObjectId().toHexString(),
	clerkUserId: 'searcher',
	role: 'member',
	status: 'active',
	profile: null
};

function createService() {
	const courses = new CourseRepository();
	vi.spyOn(DatabaseIndexInitializer, 'ensureIndexes').mockResolvedValue();
	const searchByCodePrefix = vi.spyOn(courses, 'searchByCodePrefix').mockResolvedValue([
		{
			_id: new ObjectId(),
			code: 'CISY 2253',
			title: 'Data Structures',
			institutionName: 'Alfred State College'
		}
	]);
	const service = new CourseSuggestionService(courses);
	const suggest = (
		prefix: string,
		institutionId?: string,
		actor: ApplicationUser | null = searcher
	) => service.suggestCourses(courseSuggestionQuerySchema.parse({ prefix, institutionId }), actor);
	return { suggest, searchByCodePrefix };
}

afterEach(() => vi.restoreAllMocks());

describe('course suggestion service', () => {
	it('completes a subject or the start of a code within the chosen school', async () => {
		const { suggest, searchByCodePrefix } = createService();
		const institutionId = new ObjectId();

		const response = await suggest('cisy', institutionId.toHexString());
		await suggest(' cisy 22 ', '');

		expect(searchByCodePrefix).toHaveBeenCalledWith(
			'CISY',
			institutionId,
			0,
			COURSE_SUGGESTION_LIMIT
		);
		expect(searchByCodePrefix).toHaveBeenCalledWith('CISY22', null, 0, COURSE_SUGGESTION_LIMIT);
		expect(response.suggestions).toEqual([
			expect.objectContaining({ code: 'CISY 2253', institutionName: 'Alfred State College' })
		]);
	});

	it("offers nothing for text that can't start a course code", async () => {
		const { suggest, searchByCodePrefix } = createService();

		for (const prefix of ['c', 'database systems', 'cisy-22', '2253']) {
			expect(await suggest(prefix)).toEqual({ suggestions: [] });
		}
		expect(searchByCodePrefix).not.toHaveBeenCalled();
	});

	it('refuses anyone who has not been admitted', async () => {
		const { suggest, searchByCodePrefix } = createService();

		await expect(suggest('cisy', '', null)).rejects.toBeInstanceOf(AccessDeniedError);
		expect(searchByCodePrefix).not.toHaveBeenCalled();
	});
});

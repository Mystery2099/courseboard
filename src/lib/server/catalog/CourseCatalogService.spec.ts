import { afterEach, describe, expect, it, vi } from 'vitest';
import { ObjectId } from 'mongodb';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { CourseCatalogService } from './CourseCatalogService.ts';
import { CourseRepository } from './CourseRepository.ts';
import { InstitutionRepository } from './InstitutionRepository.ts';
import { MembershipRepository } from './MembershipRepository.ts';

const administrator: ApplicationUser = {
	id: '000000000000000000000001',
	clerkUserId: 'administrator',
	role: 'administrator',
	status: 'active',
	profile: null
};

const newCourse = {
	institutionId: new ObjectId('000000000000000000000002'),
	code: ' cs   101 ',
	title: 'Introduction to Programming',
	description: 'Basics.'
};

function createService() {
	const courses = new CourseRepository();
	const service = new CourseCatalogService(
		new InstitutionRepository(),
		courses,
		new MembershipRepository()
	);
	return { service, courses };
}

afterEach(() => vi.restoreAllMocks());

describe('course catalog service', () => {
	it('stores the code as displayed and normalized', async () => {
		const { service, courses } = createService();
		vi.spyOn(DatabaseIndexInitializer, 'ensureIndexes').mockResolvedValue();
		const courseId = new ObjectId();
		const insertCourse = vi
			.spyOn(courses, 'insertIfAbsent')
			.mockResolvedValue({ id: courseId, created: true });

		const result = await service.createCourse(newCourse, administrator);

		expect(result).toEqual({ id: courseId, created: true });
		expect(insertCourse.mock.calls[0][0]).toMatchObject({
			institutionId: newCourse.institutionId,
			code: 'cs 101',
			normalizedCode: 'CS101'
		});
	});

	it('lets only administrators change the catalog', async () => {
		const { service, courses } = createService();
		const insertCourse = vi.spyOn(courses, 'insertIfAbsent');
		const member = { ...administrator, role: 'member' as const };

		await expect(service.createCourse(newCourse, member)).rejects.toThrow();
		await expect(service.createInstitution('Example University', member)).rejects.toThrow();
		expect(insertCourse).not.toHaveBeenCalled();
	});
});

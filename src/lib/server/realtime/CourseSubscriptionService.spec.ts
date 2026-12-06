import { afterEach, describe, expect, it, vi } from 'vitest';
import { CourseRepository } from '#lib/server/catalog/CourseRepository.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { ApplicationUserRepository } from '#lib/server/users/ApplicationUserRepository.ts';
import { CourseSubscriptionService } from './CourseSubscriptionService.ts';

const student: ApplicationUser = {
	id: '000000000000000000000001',
	clerkUserId: 'student',
	role: 'member',
	status: 'active',
	profile: null
};
const courseId = '000000000000000000000003';

function createService(storedUser: ApplicationUser | null, courseExists: boolean) {
	const users = new ApplicationUserRepository();
	const courses = new CourseRepository();
	vi.spyOn(users, 'findByClerkUserId').mockResolvedValue(storedUser);
	const findCourse = vi.spyOn(courses, 'exists').mockResolvedValue(courseExists);
	return { service: new CourseSubscriptionService(users, courses), findCourse };
}

afterEach(() => vi.restoreAllMocks());

describe('course subscription service', () => {
	it('allows an admitted account to hear an existing course', async () => {
		const { service } = createService(student, true);

		expect(await service.authorize('student', { courseId })).toEqual({ kind: 'allowed', courseId });
	});

	it.each([
		{ scenario: 'a malformed course id', user: student, request: { courseId: 'room:admin' } },
		{ scenario: 'an account without admission', user: null, request: { courseId } },
		{
			scenario: 'an account suspended after connecting',
			user: { ...student, status: 'suspended' as const },
			request: { courseId }
		}
	])('refuses $scenario before looking up the course', async ({ user, request }) => {
		const { service, findCourse } = createService(user, true);

		expect(await service.authorize('student', request)).toMatchObject({ kind: 'refused' });
		expect(findCourse).not.toHaveBeenCalled();
	});

	it('refuses a course that does not exist', async () => {
		const { service } = createService(student, false);

		expect(await service.authorize('student', { courseId })).toEqual({
			kind: 'refused',
			reason: 'course-not-found'
		});
	});
});

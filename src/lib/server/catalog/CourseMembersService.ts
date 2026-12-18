import { ObjectId } from 'mongodb';
import { courseIdSchema } from '#lib/contracts/CourseCatalogContract.ts';
import type {
	CourseMemberResponse,
	CourseMembersResponse
} from '#lib/contracts/CourseMembersContract.ts';
import { AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { courseRepository, type CourseRepository } from './CourseRepository.ts';
import {
	courseMembersRepository,
	type CourseMemberRow,
	type CourseMembersRepository
} from './CourseMembersRepository.ts';

/** The member list beside a course. Any admitted user can read it, as they can the course. */
export class CourseMembersService {
	private static readonly STAFF_LIMIT = 50;
	private static readonly STUDENT_LIMIT = 200;

	constructor(
		private readonly courses: CourseRepository,
		private readonly members: CourseMembersRepository
	) {}

	/** Returns null when the course doesn't exist or the id is malformed. */
	async listMembers(
		courseId: string,
		actor: ApplicationUser | null
	): Promise<CourseMembersResponse | null> {
		AccessPolicy.requireAdmittedUser(actor);
		const parsedCourseId = courseIdSchema.safeParse(courseId);
		if (!parsedCourseId.success) return null;
		const courseObjectId = new ObjectId(parsedCourseId.data);

		const [courseExists, administrators, moderators] = await Promise.all([
			this.courses.exists(courseObjectId),
			this.members.findAdministrators(CourseMembersService.STAFF_LIMIT),
			this.members.findModerators(courseObjectId, CourseMembersService.STAFF_LIMIT)
		]);
		if (!courseExists) return null;

		const administratorIds = new Set(administrators.map((row) => row._id.toHexString()));
		const courseModerators = moderators.filter(
			(row) => !administratorIds.has(row._id.toHexString())
		);
		const staffIds = [...administrators, ...courseModerators].map((row) => row._id);
		const students = await this.members.findStudents(
			courseObjectId,
			staffIds,
			CourseMembersService.STUDENT_LIMIT + 1
		);
		const listedStudents = students.slice(0, CourseMembersService.STUDENT_LIMIT);

		return {
			staff: [
				...administrators.map((row) => ({
					...CourseMembersService.toMember(row),
					role: 'administrator' as const
				})),
				...courseModerators.map((row) => ({
					...CourseMembersService.toMember(row),
					role: 'moderator' as const
				}))
			],
			taking: listedStudents.filter((row) => row.isTaking).map(CourseMembersService.toMember),
			took: listedStudents.filter((row) => !row.isTaking).map(CourseMembersService.toMember),
			hasMoreStudents: students.length > CourseMembersService.STUDENT_LIMIT
		};
	}

	private static toMember(row: CourseMemberRow): CourseMemberResponse {
		return { username: row.username, displayName: row.displayName };
	}
}

export const courseMembersService = new CourseMembersService(
	courseRepository,
	courseMembersRepository
);

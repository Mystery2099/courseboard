import { ObjectId } from 'mongodb';
import {
	courseIdSchema,
	type CatalogCourseListResponse,
	type CourseBrowseQuery,
	type CourseBrowseResponse,
	type CourseDetailResponse,
	type InstitutionListResponse
} from '#lib/contracts/CourseCatalogContract.ts';
import { AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { formatCourseCode, normalizeCourseCode } from './Course.ts';
import { courseRepository, type CourseRepository } from './CourseRepository.ts';
import { institutionRepository, type InstitutionRepository } from './InstitutionRepository.ts';
import { membershipRepository, type MembershipRepository } from './MembershipRepository.ts';

export interface NewCourse {
	institutionId: ObjectId;
	code: string;
	title: string;
	description: string;
}

export interface CatalogEntryCreation {
	id: ObjectId;
	created: boolean;
}

/** Institutions and courses. Any admitted user can browse the catalog. */
export class CourseCatalogService {
	private static readonly INSTITUTION_LIMIT = 200;
	private static readonly COURSE_PAGE_SIZE = 25;
	private static readonly CATALOG_COURSE_LIMIT = 500;

	constructor(
		private readonly institutions: InstitutionRepository,
		private readonly courses: CourseRepository,
		private readonly memberships: MembershipRepository
	) {}

	async listInstitutions(actor: ApplicationUser | null): Promise<InstitutionListResponse> {
		AccessPolicy.requireAdmittedUser(actor);
		const institutions = await this.institutions.findAll(CourseCatalogService.INSTITUTION_LIMIT);
		return {
			institutions: institutions.map((institution) => ({
				id: institution._id.toHexString(),
				name: institution.name
			}))
		};
	}

	/** Returns null when the institution doesn't exist. */
	async browseCourses(
		query: CourseBrowseQuery,
		actor: ApplicationUser | null
	): Promise<CourseBrowseResponse | null> {
		const user = AccessPolicy.requireAdmittedUser(actor);
		const institution = await this.institutions.findById(new ObjectId(query.institutionId));
		if (!institution) return null;

		const pageSize = CourseCatalogService.COURSE_PAGE_SIZE;
		const courses = await this.courses.findPageByInstitution(
			institution._id,
			query.after,
			pageSize + 1
		);
		const page = courses.slice(0, pageSize);
		const followedCourseIds = await this.memberships.findFollowedCourseIds(
			new ObjectId(user.id),
			page.map((course) => course._id)
		);
		return {
			institution: { id: institution._id.toHexString(), name: institution.name },
			courses: page.map((course) => ({
				id: course._id.toHexString(),
				code: course.code,
				title: course.title,
				isFollowed: followedCourseIds.has(course._id.toHexString())
			})),
			nextCursor: courses.length > pageSize ? page[page.length - 1].normalizedCode : null
		};
	}

	/** Returns null when the course doesn't exist or the id is malformed. */
	async getCourse(
		courseId: string,
		actor: ApplicationUser | null
	): Promise<CourseDetailResponse | null> {
		const user = AccessPolicy.requireAdmittedUser(actor);
		const parsedCourseId = courseIdSchema.safeParse(courseId);
		if (!parsedCourseId.success) return null;
		const course = await this.courses.findById(new ObjectId(parsedCourseId.data));
		if (!course) return null;

		const [institution, isFollowed] = await Promise.all([
			this.institutions.findById(course.institutionId),
			this.memberships.exists(new ObjectId(user.id), course._id)
		]);
		if (!institution) return null;
		return {
			id: course._id.toHexString(),
			code: course.code,
			title: course.title,
			description: course.description,
			institution: { id: institution._id.toHexString(), name: institution.name },
			isFollowed
		};
	}

	/** The whole catalog for administrators, up to a safety ceiling. */
	async listCatalogCourses(actor: ApplicationUser | null): Promise<CatalogCourseListResponse> {
		AccessPolicy.requireAdministrator(actor);
		const limit = CourseCatalogService.CATALOG_COURSE_LIMIT;
		const courses = await this.courses.findCatalogCourses(limit + 1);
		return {
			courses: courses.slice(0, limit).map((course) => ({
				id: course._id.toHexString(),
				code: course.code,
				title: course.title,
				institutionName: course.institutionName
			})),
			hasMoreCourses: courses.length > limit
		};
	}

	async createInstitution(
		name: string,
		actor: ApplicationUser | null
	): Promise<CatalogEntryCreation> {
		AccessPolicy.requireAdministrator(actor);
		await DatabaseIndexInitializer.ensureIndexes();
		return this.institutions.insertIfAbsent(name, new Date());
	}

	/** An existing course with the same code at the institution is left unchanged. */
	async createCourse(
		newCourse: NewCourse,
		actor: ApplicationUser | null
	): Promise<CatalogEntryCreation> {
		AccessPolicy.requireAdministrator(actor);
		await DatabaseIndexInitializer.ensureIndexes();
		return this.courses.insertIfAbsent({
			institutionId: newCourse.institutionId,
			code: formatCourseCode(newCourse.code),
			normalizedCode: normalizeCourseCode(newCourse.code),
			title: newCourse.title.trim(),
			description: newCourse.description.trim(),
			createdAt: new Date()
		});
	}
}

export const courseCatalogService = new CourseCatalogService(
	institutionRepository,
	courseRepository,
	membershipRepository
);

import type { Collection, Document, ObjectId } from 'mongodb';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { COURSES_COLLECTION_NAME, type CourseDocument } from './Course.ts';
import { INSTITUTIONS_COLLECTION_NAME } from './Institution.ts';

export type CourseSummary = Pick<CourseDocument, '_id' | 'code' | 'normalizedCode' | 'title'>;

export type CourseDetail = CourseSummary & Pick<CourseDocument, 'institutionId' | 'description'>;

export interface CourseDetailWithInstitution extends CourseDetail {
	institutionName: string;
}

export interface CatalogCourse {
	_id: ObjectId;
	code: string;
	title: string;
	institutionName: string;
}

export type CourseOption = Pick<CourseDocument, '_id' | 'code' | 'title'>;

/** A course in search results, with its school's name joined in. */
export interface CourseSearchRow {
	_id: ObjectId;
	code: string;
	title: string;
	institutionName: string;
}

const COURSE_CACHE_TTL_MILLISECONDS = 30_000;
const MAX_CACHED_COURSES = 2_000;

export class CourseRepository {
	private static readonly SUMMARY_PROJECTION = {
		code: 1,
		normalizedCode: 1,
		title: 1
	} as const;

	/** Positive-hit cache for immutable course catalog metadata, keyed by database and course id. */
	private readonly detailCache = new Map<
		string,
		{ detail: CourseDetailWithInstitution; expiresAt: number }
	>();
	private readonly existenceCache = new Map<string, number>();

	private database() {
		return mongoClientProvider.getDatabase();
	}

	private collection(): Collection<CourseDocument> {
		return this.database().collection<CourseDocument>(COURSES_COLLECTION_NAME);
	}

	async ensureIndexes(): Promise<void> {
		// Also serves browsing one institution's courses in code order.
		await this.collection().createIndex({ institutionId: 1, normalizedCode: 1 }, { unique: true });
		// Course-code lookup across every school; the index above serves it within one school.
		await this.collection().createIndex({ normalizedCode: 1 });
		await this.collection().createIndex(
			{ title: 'text', code: 'text', description: 'text' },
			{ name: 'course_text', weights: { title: 3, code: 2, description: 1 } }
		);
	}

	/** One page of an institution's courses in code order, starting after `afterNormalizedCode`. */
	async findPageByInstitution(
		institutionId: ObjectId,
		afterNormalizedCode: string | undefined,
		limit: number
	): Promise<CourseSummary[]> {
		const filter = afterNormalizedCode
			? { institutionId, normalizedCode: { $gt: afterNormalizedCode } }
			: { institutionId };
		return this.collection()
			.find(filter, {
				projection: CourseRepository.SUMMARY_PROJECTION,
				sort: { normalizedCode: 1 },
				limit
			})
			.toArray();
	}

	/** Courses whose normalized code starts with `codePrefix`, in code order. */
	async searchByCodePrefix(
		codePrefix: string,
		institutionId: ObjectId | null,
		skip: number,
		limit: number
	): Promise<CourseSearchRow[]> {
		const pattern = new RegExp(`^${codePrefix.replace(/[^A-Z0-9]/g, '')}`);
		return this.aggregateSearchRows(
			[
				{ $match: { normalizedCode: pattern, ...(institutionId && { institutionId }) } },
				{ $sort: { normalizedCode: 1, _id: 1 } }
			],
			skip,
			limit
		);
	}

	/** Courses matching `text` through the text index, most relevant first. */
	async searchByText(
		text: string,
		institutionId: ObjectId | null,
		skip: number,
		limit: number
	): Promise<CourseSearchRow[]> {
		return this.aggregateSearchRows(
			[
				{ $match: { $text: { $search: text }, ...(institutionId && { institutionId }) } },
				{ $sort: { score: { $meta: 'textScore' }, normalizedCode: 1, _id: 1 } }
			],
			skip,
			limit
		);
	}

	/** One school's courses in code order, for limiting other searches to that school. */
	async findOptionsByInstitution(institutionId: ObjectId, limit: number): Promise<CourseOption[]> {
		return this.collection()
			.find<CourseOption>(
				{ institutionId },
				{ projection: { code: 1, title: 1 }, sort: { normalizedCode: 1 }, limit }
			)
			.toArray();
	}

	private aggregateSearchRows(
		matchAndSort: Document[],
		skip: number,
		limit: number
	): Promise<CourseSearchRow[]> {
		return this.collection()
			.aggregate<CourseSearchRow>([
				...matchAndSort,
				{ $skip: skip },
				{ $limit: limit },
				{
					$lookup: {
						from: INSTITUTIONS_COLLECTION_NAME,
						localField: 'institutionId',
						foreignField: '_id',
						as: 'institution',
						pipeline: [{ $project: { _id: 0, name: 1 } }]
					}
				},
				{ $unwind: '$institution' },
				{ $project: { code: 1, title: 1, institutionName: '$institution.name' } }
			])
			.toArray();
	}

	/** Courses grouped by institution in code order, using the (institutionId, normalizedCode) index. */
	async findCatalogCourses(limit: number): Promise<CatalogCourse[]> {
		return this.collection()
			.aggregate<CatalogCourse>([
				{ $sort: { institutionId: 1, normalizedCode: 1 } },
				{ $limit: limit },
				{
					$lookup: {
						from: INSTITUTIONS_COLLECTION_NAME,
						localField: 'institutionId',
						foreignField: '_id',
						as: 'institution',
						pipeline: [{ $project: { name: 1 } }]
					}
				},
				{ $unwind: '$institution' },
				{ $project: { code: 1, title: 1, institutionName: '$institution.name' } }
			])
			.toArray();
	}

	async findById(courseId: ObjectId): Promise<CourseDetail | null> {
		return this.collection().findOne(
			{ _id: courseId },
			{
				projection: { ...CourseRepository.SUMMARY_PROJECTION, institutionId: 1, description: 1 }
			}
		);
	}

	/** Fetches a course with its institution's name in a single round-trip. */
	async findDetailWithInstitution(courseId: ObjectId): Promise<CourseDetailWithInstitution | null> {
		const dbName = this.database().databaseName;
		const cacheKey = `${dbName}:${courseId.toHexString()}`;
		const now = Date.now();
		const cached = this.detailCache.get(cacheKey);
		if (cached) {
			if (cached.expiresAt > now) {
				this.detailCache.delete(cacheKey);
				this.detailCache.set(cacheKey, cached);
				return cached.detail;
			}
			this.detailCache.delete(cacheKey);
		}
		const [course] = await this.collection()
			.aggregate<CourseDetailWithInstitution>([
				{ $match: { _id: courseId } },
				{
					$lookup: {
						from: INSTITUTIONS_COLLECTION_NAME,
						localField: 'institutionId',
						foreignField: '_id',
						as: 'institution',
						pipeline: [{ $project: { _id: 0, name: 1 } }]
					}
				},
				{ $unwind: '$institution' },
				{
					$project: {
						...CourseRepository.SUMMARY_PROJECTION,
						institutionId: 1,
						description: 1,
						institutionName: '$institution.name'
					}
				}
			])
			.toArray();
		if (course) {
			const expiresAt = now + COURSE_CACHE_TTL_MILLISECONDS;
			if (this.detailCache.size >= MAX_CACHED_COURSES) {
				const oldestKey = this.detailCache.keys().next().value;
				if (oldestKey !== undefined) this.detailCache.delete(oldestKey);
			}
			this.detailCache.set(cacheKey, { detail: course, expiresAt });
			this.rememberExists(cacheKey, expiresAt);
		}
		return course ?? null;
	}

	async exists(courseId: ObjectId): Promise<boolean> {
		const dbName = this.database().databaseName;
		const cacheKey = `${dbName}:${courseId.toHexString()}`;
		const now = Date.now();
		const expiresAt = this.existenceCache.get(cacheKey);
		if (expiresAt !== undefined) {
			if (expiresAt > now) return true;
			this.existenceCache.delete(cacheKey);
		}
		const course = await this.collection().findOne({ _id: courseId }, { projection: { _id: 1 } });
		if (course !== null) {
			this.rememberExists(cacheKey, now + COURSE_CACHE_TTL_MILLISECONDS);
			return true;
		}
		return false;
	}

	private rememberExists(cacheKey: string, expiresAt: number): void {
		if (this.existenceCache.size >= MAX_CACHED_COURSES) {
			const oldestKey = this.existenceCache.keys().next().value;
			if (oldestKey !== undefined) this.existenceCache.delete(oldestKey);
		}
		this.existenceCache.set(cacheKey, expiresAt);
	}

	/** Leaves an existing course with the same normalized code at the institution unchanged. */
	async insertIfAbsent(
		course: Omit<CourseDocument, '_id'>
	): Promise<{ id: ObjectId; created: boolean }> {
		const { institutionId, normalizedCode } = course;
		const result = await this.collection().findOneAndUpdate(
			{ institutionId, normalizedCode },
			{ $setOnInsert: course },
			{ upsert: true, returnDocument: 'after', includeResultMetadata: true, projection: { _id: 1 } }
		);
		return { id: result.value!._id, created: !result.lastErrorObject?.updatedExisting };
	}
}

export const courseRepository = new CourseRepository();

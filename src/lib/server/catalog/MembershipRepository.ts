import type { ClientSession, Collection, ObjectId } from 'mongodb';
import { MongoErrorClassifier } from '#lib/server/persistence/MongoErrorClassifier.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { COURSES_COLLECTION_NAME } from './Course.ts';
import { INSTITUTIONS_COLLECTION_NAME } from './Institution.ts';
import { MEMBERSHIPS_COLLECTION_NAME, type MembershipDocument } from './Membership.ts';

export interface FollowedCourse {
	courseId: ObjectId;
	code: string;
	title: string;
	institutionName: string;
}

export class MembershipRepository {
	private collection(): Collection<MembershipDocument> {
		return mongoClientProvider
			.getDatabase()
			.collection<MembershipDocument>(MEMBERSHIPS_COLLECTION_NAME);
	}

	async ensureIndexes(): Promise<void> {
		await this.collection().createIndexes([
			{ key: { userId: 1, courseId: 1 }, unique: true },
			{ key: { userId: 1, followedAt: -1 } }
		]);
		// Replaced by the index above when spaces were removed. It is dropped only once the new one
		// exists, so uniqueness never lapses, and it has to go: memberships no longer have a
		// `spaceId`, so it would treat every new one as a duplicate of the user's first.
		await this.collection()
			.dropIndex('userId_1_spaceId_1')
			.catch((cause: unknown) => {
				if (!MongoErrorClassifier.isIndexNotFoundError(cause)) throw cause;
			});
	}

	/** Idempotent: following a course twice keeps the original `followedAt`. */
	async insertIfAbsent(userId: ObjectId, courseId: ObjectId, followedAt: Date): Promise<void> {
		await this.collection().updateOne(
			{ userId, courseId },
			{ $setOnInsert: { userId, courseId, followedAt } },
			{ upsert: true }
		);
	}

	async delete(userId: ObjectId, courseId: ObjectId): Promise<void> {
		await this.collection().deleteOne({ userId, courseId });
	}

	async deleteAllOf(userId: ObjectId, session: ClientSession): Promise<void> {
		await this.collection().deleteMany({ userId }, { session });
	}

	async exists(userId: ObjectId, courseId: ObjectId): Promise<boolean> {
		const membership = await this.collection().findOne(
			{ userId, courseId },
			{ projection: { _id: 1 } }
		);
		return membership !== null;
	}

	/** Which of `courseIds` the user follows. */
	async findFollowedCourseIds(userId: ObjectId, courseIds: ObjectId[]): Promise<Set<string>> {
		const memberships = await this.collection()
			.find({ userId, courseId: { $in: courseIds } }, { projection: { _id: 0, courseId: 1 } })
			.toArray();
		return new Set(memberships.map((membership) => membership.courseId.toHexString()));
	}

	/** The user's followed courses, most recently followed first, joined with course and school. */
	async findFollowedCourses(userId: ObjectId, limit: number): Promise<FollowedCourse[]> {
		return this.collection()
			.aggregate<FollowedCourse>([
				{ $match: { userId } },
				{ $sort: { followedAt: -1 } },
				{ $limit: limit },
				{
					$lookup: {
						from: COURSES_COLLECTION_NAME,
						localField: 'courseId',
						foreignField: '_id',
						as: 'course',
						pipeline: [{ $project: { code: 1, title: 1, institutionId: 1 } }]
					}
				},
				{ $unwind: '$course' },
				{
					$lookup: {
						from: INSTITUTIONS_COLLECTION_NAME,
						localField: 'course.institutionId',
						foreignField: '_id',
						as: 'institution',
						pipeline: [{ $project: { name: 1 } }]
					}
				},
				{ $unwind: '$institution' },
				{
					$project: {
						_id: 0,
						courseId: 1,
						code: '$course.code',
						title: '$course.title',
						institutionName: '$institution.name'
					}
				}
			])
			.toArray();
	}
}

export const membershipRepository = new MembershipRepository();

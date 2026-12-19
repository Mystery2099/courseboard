import type { Collection, Document, ObjectId } from 'mongodb';
import {
	ACADEMIC_HISTORIES_COLLECTION_NAME,
	type AcademicHistoryEntryDocument
} from '#lib/server/history/AcademicHistoryEntry.ts';
import {
	MODERATOR_ASSIGNMENTS_COLLECTION_NAME,
	type ModeratorAssignmentDocument
} from '#lib/server/moderation/ModeratorAssignment.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import {
	USERS_COLLECTION_NAME,
	type ApplicationUserDocument
} from '#lib/server/users/ApplicationUser.ts';

export interface CourseMemberRow {
	_id: ObjectId;
	username: string;
	displayName: string;
}

export interface CourseStudentRow extends CourseMemberRow {
	isTaking: boolean;
}

/**
 * Reads who belongs to a course. Students come only from entries their owners made visible, so a
 * private entry never lists anyone, and following a course never does either.
 */
export class CourseMembersRepository {
	/** Active, onboarded accounts; the same rule people search lists by. */
	private static readonly LISTED_USER_FILTER: Document = {
		status: 'active',
		username: { $exists: true }
	};

	private users(): Collection<ApplicationUserDocument> {
		return mongoClientProvider
			.getDatabase()
			.collection<ApplicationUserDocument>(USERS_COLLECTION_NAME);
	}

	private moderatorAssignments(): Collection<ModeratorAssignmentDocument> {
		return mongoClientProvider
			.getDatabase()
			.collection<ModeratorAssignmentDocument>(MODERATOR_ASSIGNMENTS_COLLECTION_NAME);
	}

	private histories(): Collection<AcademicHistoryEntryDocument> {
		return mongoClientProvider
			.getDatabase()
			.collection<AcademicHistoryEntryDocument>(ACADEMIC_HISTORIES_COLLECTION_NAME);
	}

	/**
	 * Staff lists aren't capped: only administrators create them, and a capped list would put
	 * someone left out under the students instead.
	 */
	findAdministrators(): Promise<CourseMemberRow[]> {
		return this.users()
			.find<CourseMemberRow>(
				{ ...CourseMembersRepository.LISTED_USER_FILTER, role: 'administrator' },
				{ projection: { _id: 1, username: 1, displayName: 1 } }
			)
			.sort({ displayName: 1, _id: 1 })
			.toArray();
	}

	findModerators(courseId: ObjectId): Promise<CourseMemberRow[]> {
		return this.moderatorAssignments()
			.aggregate<CourseMemberRow>([
				{ $match: { courseId } },
				...CourseMembersRepository.listedUserStages(),
				{ $sort: { displayName: 1, _id: 1 } }
			])
			.toArray();
	}

	/**
	 * Students showing a Taking or Took entry for the course, other than `excludedUserIds`. Someone
	 * with both counts as Taking, since a repeated attempt is the current one.
	 */
	findStudents(
		courseId: ObjectId,
		excludedUserIds: ObjectId[],
		limit: number
	): Promise<CourseStudentRow[]> {
		return this.histories()
			.aggregate<CourseStudentRow>([
				{
					$match: {
						courseId,
						visibility: 'visible',
						status: { $in: ['taking', 'took'] },
						userId: { $nin: excludedUserIds }
					}
				},
				{ $group: { _id: '$userId', isTaking: { $max: { $eq: ['$status', 'taking'] } } } },
				{ $set: { userId: '$_id' } },
				...CourseMembersRepository.listedUserStages({ isTaking: 1 }),
				{ $sort: { displayName: 1, _id: 1 } },
				{ $limit: limit }
			])
			.toArray();
	}

	/** Replaces each row's `userId` with that listed user's public name fields, dropping the rest. */
	private static listedUserStages(keptFields: Document = {}): Document[] {
		return [
			{
				$lookup: {
					from: USERS_COLLECTION_NAME,
					localField: 'userId',
					foreignField: '_id',
					as: 'user',
					pipeline: [
						{ $match: CourseMembersRepository.LISTED_USER_FILTER },
						{ $project: { _id: 1, username: 1, displayName: 1 } }
					]
				}
			},
			{ $unwind: '$user' },
			{
				$project: {
					_id: '$user._id',
					username: '$user.username',
					displayName: '$user.displayName',
					...keptFields
				}
			}
		];
	}
}

export const courseMembersRepository = new CourseMembersRepository();

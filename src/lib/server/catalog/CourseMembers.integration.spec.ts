import { expect, it, vi } from 'vitest';
import { MongoClient, ObjectId } from 'mongodb';
import type { HistoryStatus, HistoryVisibility } from '#lib/contracts/AcademicHistoryContract.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { courseMembersService } from './CourseMembersService.ts';

const testMongoDbUri = process.env.TEST_MONGODB_URI;

/** Opt in against a throwaway local MongoDB, never the application's configured database. */
it.skipIf(!testMongoDbUri)(
	'lists staff once and only students who show a Taking or Took entry',
	async () => {
		if (!testMongoDbUri || !/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(testMongoDbUri)) {
			throw new Error('TEST_MONGODB_URI must point to a local 127.0.0.1 port.');
		}
		const client = new MongoClient(testMongoDbUri);
		const database = client.db(`course_members_verification_${new ObjectId().toHexString()}`);
		vi.spyOn(mongoClientProvider, 'getDatabase').mockReturnValue(database);
		try {
			await client.connect();
			const courseId = new ObjectId();
			const otherCourseId = new ObjectId();
			await database.collection('courses').insertMany([{ _id: courseId }, { _id: otherCourseId }]);

			const addUser = async (username: string | null, account: Record<string, unknown> = {}) => {
				const userId = new ObjectId();
				await database.collection('users').insertOne({
					_id: userId,
					role: 'member',
					status: 'active',
					...(username && { username, displayName: `${username} Student` }),
					...account
				});
				return userId;
			};
			const addEntry = (
				userId: ObjectId,
				status: HistoryStatus,
				visibility: HistoryVisibility,
				entryCourseId = courseId,
				year = 2026
			) =>
				database.collection('academicHistories').insertOne({
					userId,
					courseId: entryCourseId,
					status,
					term: status === 'planning' ? null : { season: 'fall', year },
					visibility,
					privateNote: 'never returned'
				});
			const assignModerator = (userId: ObjectId, assignedCourseId = courseId) =>
				database
					.collection('moderatorAssignments')
					.insertOne({ userId, courseId: assignedCourseId });

			const admin = await addUser('admin', { role: 'administrator' });
			await addEntry(admin, 'taking', 'visible');
			await addUser('suspended_admin', { role: 'administrator', status: 'suspended' });
			const moderator = await addUser('moderator');
			await assignModerator(moderator);
			await addEntry(moderator, 'took', 'visible');
			await assignModerator(admin);
			await assignModerator(await addUser('elsewhere_moderator'), otherCourseId);

			const repeater = await addUser('repeater');
			await addEntry(repeater, 'took', 'visible', courseId, 2025);
			await addEntry(repeater, 'taking', 'visible');
			// A private retake doesn't move a visible earlier attempt.
			const quietRetaker = await addUser('quiet_retaker');
			await addEntry(quietRetaker, 'took', 'visible', courseId, 2025);
			await addEntry(quietRetaker, 'taking', 'private');
			await addEntry(await addUser('alumna'), 'took', 'visible');
			await addEntry(await addUser('secretive'), 'taking', 'private');
			await addEntry(await addUser('planner'), 'planning', 'visible');
			await addEntry(await addUser('suspended', { status: 'suspended' }), 'took', 'visible');
			await addEntry(await addUser(null), 'took', 'visible');
			await addEntry(await addUser('elsewhere'), 'took', 'visible', otherCourseId);
			await database
				.collection('memberships')
				.insertOne({ userId: await addUser('follower'), courseId });

			const viewer: ApplicationUser = {
				id: repeater.toHexString(),
				clerkUserId: 'user_viewer',
				role: 'member',
				status: 'active',
				profile: null
			};
			const members = await courseMembersService.listMembers(courseId.toHexString(), viewer);

			// Each person appears once, under their highest role; a course's moderators stay in it.
			expect(members).toEqual({
				staff: [
					{ username: 'admin', displayName: 'admin Student', role: 'administrator' },
					{ username: 'moderator', displayName: 'moderator Student', role: 'moderator' }
				],
				// A repeated attempt counts as the current one.
				taking: [{ username: 'repeater', displayName: 'repeater Student' }],
				// Private and Planning entries, following, suspended accounts, and accounts without a
				// profile list nobody.
				took: [
					{ username: 'alumna', displayName: 'alumna Student' },
					{ username: 'quiet_retaker', displayName: 'quiet_retaker Student' }
				],
				hasMoreStudents: false
			});
			expect(
				await courseMembersService.listMembers(new ObjectId().toHexString(), viewer)
			).toBeNull();
		} finally {
			vi.restoreAllMocks();
			await database.dropDatabase().catch(() => undefined);
			await client.close();
		}
	}
);

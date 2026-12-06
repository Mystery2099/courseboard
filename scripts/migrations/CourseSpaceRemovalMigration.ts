/**
 * Removes the `spaces` collection and the `spaceId` copies on courses, posts, memberships, and
 * moderator assignments. Every one of those already carries `courseId`, which is what the app now
 * uses. Run it once, after the release without spaces is deployed, from the project root:
 *
 *   pnpm db:migrate:remove-course-spaces
 *
 * It reads MONGODB_URI and MONGODB_DATABASE_NAME from the environment or `.env`, and is safe to
 * repeat. The indexes are changed by the app at startup, not here.
 */
import { MongoClient, type Db } from 'mongodb';

const COLLECTIONS_WITH_SPACE_ID = ['courses', 'posts', 'memberships', 'moderatorAssignments'];

class CourseSpaceRemovalMigration {
	constructor(private readonly database: Db) {}

	async run(): Promise<void> {
		await this.requireCourseIdOnEveryDocument();
		for (const collectionName of COLLECTIONS_WITH_SPACE_ID) {
			const result = await this.database
				.collection(collectionName)
				.updateMany({ spaceId: { $exists: true } }, { $unset: { spaceId: '' } });
			console.log(`${collectionName}: removed spaceId from ${result.modifiedCount} documents`);
		}
		await this.dropSpaces();
	}

	/** Without a course id, a document would lose its only link to its course. */
	private async requireCourseIdOnEveryDocument(): Promise<void> {
		for (const collectionName of COLLECTIONS_WITH_SPACE_ID.filter((name) => name !== 'courses')) {
			const orphanCount = await this.database
				.collection(collectionName)
				.countDocuments({ spaceId: { $exists: true }, courseId: { $exists: false } });
			if (orphanCount > 0) {
				throw new Error(
					`${orphanCount} ${collectionName} documents have a spaceId but no courseId; nothing was changed.`
				);
			}
		}
	}

	/** From MongoDB 7.0, dropping a collection that doesn't exist succeeds, so a rerun is fine. */
	private async dropSpaces(): Promise<void> {
		await this.database.collection('spaces').drop();
		console.log('spaces: dropped');
	}
}

const uri = process.env.MONGODB_URI;
const databaseName = process.env.MONGODB_DATABASE_NAME;
if (!uri || !databaseName) {
	console.error('Set MONGODB_URI and MONGODB_DATABASE_NAME.');
	process.exit(1);
}
const client = new MongoClient(uri);
try {
	await new CourseSpaceRemovalMigration(client.db(databaseName)).run();
} finally {
	await client.close();
}

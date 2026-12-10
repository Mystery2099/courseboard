import type { Collection, ObjectId } from 'mongodb';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { PROFANITY_TERMS_COLLECTION_NAME, type ProfanityTermDocument } from './ProfanityTerm.ts';

export class ProfanityTermRepository {
	private collection(): Collection<ProfanityTermDocument> {
		return mongoClientProvider
			.getDatabase()
			.collection<ProfanityTermDocument>(PROFANITY_TERMS_COLLECTION_NAME);
	}

	async ensureIndexes(): Promise<void> {
		// Each term once per kind; also orders the admin list.
		await this.collection().createIndex({ kind: 1, text: 1 }, { unique: true });
	}

	/** Every term, by kind and then alphabetically. The list is short, so it's read whole. */
	async findAll(): Promise<ProfanityTermDocument[]> {
		return this.collection().find().sort({ kind: 1, text: 1 }).toArray();
	}

	async count(): Promise<number> {
		return this.collection().countDocuments();
	}

	async insert(term: ProfanityTermDocument): Promise<void> {
		await this.collection().insertOne(term);
	}

	/** Returns the removed term's text, or null when there was none. */
	async delete(termId: ObjectId): Promise<string | null> {
		const removed = await this.collection().findOneAndDelete(
			{ _id: termId },
			{ projection: { text: 1 } }
		);
		return removed?.text ?? null;
	}
}

export const profanityTermRepository = new ProfanityTermRepository();

import type { Collection, ObjectId } from 'mongodb';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import {
	INSTITUTIONS_COLLECTION_NAME,
	normalizeInstitutionName,
	type InstitutionDocument
} from './Institution.ts';

export type InstitutionSummary = Pick<InstitutionDocument, '_id' | 'name'>;

const INSTITUTION_CACHE_TTL_MILLISECONDS = 30_000;
const MAX_CACHED_INSTITUTIONS = 500;

interface CachedEntry<Value> {
	value: Value;
	expiresAt: number;
}

export class InstitutionRepository {
	private static readonly SUMMARY_PROJECTION = { name: 1 } as const;

	private readonly byIdCache = new Map<string, CachedEntry<InstitutionSummary>>();
	private readonly listCache = new Map<string, CachedEntry<InstitutionSummary[]>>();
	/** Incremented on every insert so an older in-flight `findAll` never caches stale results. */
	private listCacheVersion = 0;

	private database() {
		return mongoClientProvider.getDatabase();
	}

	private collection(): Collection<InstitutionDocument> {
		return this.database().collection<InstitutionDocument>(INSTITUTIONS_COLLECTION_NAME);
	}

	async ensureIndexes(): Promise<void> {
		await this.collection().createIndex({ normalizedName: 1 }, { unique: true });
	}

	/** Institutions ordered by name. The catalog is administrator-managed, so `limit` is a ceiling. */
	async findAll(limit: number): Promise<InstitutionSummary[]> {
		const dbName = this.database().databaseName;
		const cacheKey = `${dbName}:${limit}`;
		const now = Date.now();
		const cached = this.listCache.get(cacheKey);
		if (cached && cached.expiresAt > now) {
			return cached.value;
		}
		const versionBeforeRead = this.listCacheVersion;
		const institutions = await this.collection()
			.find(
				{},
				{ projection: InstitutionRepository.SUMMARY_PROJECTION, sort: { normalizedName: 1 }, limit }
			)
			.toArray();
		const expiresAt = now + INSTITUTION_CACHE_TTL_MILLISECONDS;
		if (this.listCacheVersion === versionBeforeRead) {
			this.listCache.set(cacheKey, { value: institutions, expiresAt });
		}
		for (const institution of institutions) {
			this.rememberById(dbName, institution, expiresAt);
		}
		return institutions;
	}

	async findById(institutionId: ObjectId): Promise<InstitutionSummary | null> {
		const dbName = this.database().databaseName;
		const cacheKey = `${dbName}:${institutionId.toHexString()}`;
		const now = Date.now();
		const cached = this.byIdCache.get(cacheKey);
		if (cached) {
			if (cached.expiresAt > now) return cached.value;
			this.byIdCache.delete(cacheKey);
		}
		const institution = await this.collection().findOne(
			{ _id: institutionId },
			{ projection: InstitutionRepository.SUMMARY_PROJECTION }
		);
		if (institution) {
			this.rememberById(dbName, institution, now + INSTITUTION_CACHE_TTL_MILLISECONDS);
		}
		return institution;
	}

	/** Creates the institution unless one with the same normalized name exists; returns its id. */
	async insertIfAbsent(name: string, createdAt: Date): Promise<{ id: ObjectId; created: boolean }> {
		const normalizedName = normalizeInstitutionName(name);
		const result = await this.collection().findOneAndUpdate(
			{ normalizedName },
			{ $setOnInsert: { name: name.trim(), normalizedName, createdAt } },
			{ upsert: true, returnDocument: 'after', includeResultMetadata: true, projection: { _id: 1 } }
		);
		if (!result.lastErrorObject?.updatedExisting) {
			this.listCacheVersion += 1;
			this.listCache.clear();
		}
		return { id: result.value!._id, created: !result.lastErrorObject?.updatedExisting };
	}

	private rememberById(dbName: string, institution: InstitutionSummary, expiresAt: number): void {
		if (this.byIdCache.size >= MAX_CACHED_INSTITUTIONS) {
			const oldestKey = this.byIdCache.keys().next().value;
			if (oldestKey !== undefined) this.byIdCache.delete(oldestKey);
		}
		this.byIdCache.set(`${dbName}:${institution._id.toHexString()}`, {
			value: institution,
			expiresAt
		});
	}
}

export const institutionRepository = new InstitutionRepository();

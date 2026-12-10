import { ObjectId } from 'mongodb';
import {
	profanityTermIdSchema,
	type AddProfanityTermRequest,
	type ProfanityTermAdditionResult,
	type ProfanityTermListResponse,
	type ProfanityTermResponse
} from '#lib/contracts/ProfanityTermContract.ts';
import { AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import { MongoErrorClassifier } from '#lib/server/persistence/MongoErrorClassifier.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { profanityFilter, type ProfanityFilter } from './ProfanityFilter.ts';
import { ProfanityMatcher } from './ProfanityMatcher.ts';
import type { ProfanityTermDocument } from './ProfanityTerm.ts';
import {
	profanityTermRepository,
	type ProfanityTermRepository
} from './ProfanityTermRepository.ts';

/** Administrators keep a short list of blocked terms and the phrases allowed despite them. */
export class ProfanityTermService {
	private static readonly TERM_LIMIT = 500;

	constructor(
		private readonly terms: ProfanityTermRepository,
		private readonly filter: ProfanityFilter
	) {}

	async listTerms(actor: ApplicationUser | null): Promise<ProfanityTermListResponse> {
		AccessPolicy.requireAdministrator(actor);
		const terms = await this.terms.findAll();
		return { terms: terms.map(ProfanityTermService.toResponse) };
	}

	async addTerm(
		{ kind, text }: AddProfanityTermRequest,
		actor: ApplicationUser | null
	): Promise<ProfanityTermAdditionResult> {
		const administrator = AccessPolicy.requireAdministrator(actor);
		if ((await this.terms.count()) >= ProfanityTermService.TERM_LIMIT) {
			return { kind: 'profanity-term-limit-reached' };
		}
		const term: ProfanityTermDocument = {
			_id: new ObjectId(),
			kind,
			text: ProfanityMatcher.normalize(text),
			createdById: new ObjectId(administrator.id),
			createdAt: new Date()
		};
		// The unique index is what refuses a term that is already listed.
		await DatabaseIndexInitializer.ensureIndexes();
		try {
			await this.terms.insert(term);
		} catch (cause) {
			if (MongoErrorClassifier.isDuplicateKeyError(cause)) return { kind: 'profanity-term-exists' };
			throw cause;
		}
		this.filter.invalidate();
		return { kind: 'added', term: ProfanityTermService.toResponse(term) };
	}

	/** Returns the removed text, or null when the term doesn't exist or the id is malformed. */
	async removeTerm(termId: string, actor: ApplicationUser | null): Promise<string | null> {
		AccessPolicy.requireAdministrator(actor);
		const parsedTermId = profanityTermIdSchema.safeParse(termId);
		if (!parsedTermId.success) return null;
		const removedText = await this.terms.delete(new ObjectId(parsedTermId.data));
		if (removedText !== null) this.filter.invalidate();
		return removedText;
	}

	private static toResponse(term: ProfanityTermDocument): ProfanityTermResponse {
		return {
			id: term._id.toHexString(),
			kind: term.kind,
			text: term.text,
			createdAt: term.createdAt.toISOString()
		};
	}
}

export const profanityTermService = new ProfanityTermService(
	profanityTermRepository,
	profanityFilter
);

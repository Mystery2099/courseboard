import type { ObjectId } from 'mongodb';
import type { ProfanityTermKind } from '#lib/contracts/ProfanityTermContract.ts';

export const PROFANITY_TERMS_COLLECTION_NAME = 'profanityTerms';

/** A blocked term or an allowed phrase, kept in the matcher's normalized form. */
export interface ProfanityTermDocument {
	_id: ObjectId;
	kind: ProfanityTermKind;
	text: string;
	createdById: ObjectId;
	createdAt: Date;
}

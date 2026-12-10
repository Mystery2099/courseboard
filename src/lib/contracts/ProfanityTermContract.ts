import { z } from 'zod';
import { objectIdSchema } from './ApiContract.ts';
import type { ValidationErrorCode } from './ErrorContract.ts';

/** A blocked term refuses text that uses it; an allowed phrase is fine even though it contains one. */
export const PROFANITY_TERM_KINDS = ['blocked', 'allowed'] as const;
export type ProfanityTermKind = (typeof PROFANITY_TERM_KINDS)[number];

export const PROFANITY_TERM_MAX_LENGTH = 60;

export const profanityTermIdSchema = objectIdSchema;

/** One or more words on one line, starting and ending with a letter or number. */
export const addProfanityTermSchema = z.object({
	kind: z.enum(PROFANITY_TERM_KINDS),
	text: z
		.string()
		.trim()
		.min(1, 'filter-word-required' satisfies ValidationErrorCode)
		.max(PROFANITY_TERM_MAX_LENGTH, 'text-too-long' satisfies ValidationErrorCode)
		.regex(
			/^[\p{L}\p{N}](?:[^\p{C}]*[\p{L}\p{M}\p{N}])?$/u,
			'filter-word-format' satisfies ValidationErrorCode
		)
});

export type AddProfanityTermRequest = z.output<typeof addProfanityTermSchema>;

export interface ProfanityTermResponse {
	id: string;
	kind: ProfanityTermKind;
	/** Stored in the matcher's normalized, lowercase form. */
	text: string;
	createdAt: string;
}

export interface ProfanityTermListResponse {
	terms: ProfanityTermResponse[];
}

export type ProfanityTermAdditionResult =
	| { kind: 'added'; term: ProfanityTermResponse }
	| { kind: 'profanity-term-exists' }
	| { kind: 'profanity-term-limit-reached' };

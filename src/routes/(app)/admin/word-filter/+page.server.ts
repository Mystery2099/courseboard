import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { toValidationCode, type ErrorCode } from '#lib/contracts/ErrorContract.ts';
import {
	addProfanityTermSchema,
	profanityTermIdSchema
} from '#lib/contracts/ProfanityTermContract.ts';
import { AccessGuard } from '#lib/server/access/AccessGuard.ts';
import { FormActionBody } from '#lib/server/http/FormActionBody.ts';
import { profanityTermService } from '#lib/server/profanity/ProfanityTermService.ts';
import type { Actions, PageServerLoad } from './$types';

const removeTermSchema = z.object({ termId: profanityTermIdSchema });

export const load: PageServerLoad = async ({ locals }) => {
	const administrator = AccessGuard.requireAdministrator(locals);
	return profanityTermService.listTerms(administrator);
};

export const actions: Actions = {
	add: async ({ locals, request }) => {
		const administrator = AccessGuard.requireAdministrator(locals);
		const formData = Object.fromEntries(await FormActionBody.read(request));
		const submittedKind = formData.kind === 'allowed' ? 'allowed' : 'blocked';
		const text = String(formData.text ?? '');
		const parsed = addProfanityTermSchema.safeParse({ kind: formData.kind, text });
		if (!parsed.success) {
			const addError: ErrorCode =
				toValidationCode(parsed.error.issues[0]?.message) ?? 'invalid-input';
			return fail(400, { addError, kind: submittedKind, text });
		}

		const result = await profanityTermService.addTerm(parsed.data, administrator);
		if (result.kind !== 'added') {
			return fail(409, { addError: result.kind, kind: submittedKind, text });
		}
		return { addedTerm: result.term };
	},
	remove: async ({ locals, request }) => {
		const administrator = AccessGuard.requireAdministrator(locals);
		const parsed = removeTermSchema.safeParse(
			Object.fromEntries(await FormActionBody.read(request))
		);
		if (!parsed.success) return fail(400, { removeError: 'invalid-input' satisfies ErrorCode });

		const removedText = await profanityTermService.removeTerm(parsed.data.termId, administrator);
		if (removedText === null) {
			return fail(404, { removeError: 'profanity-term-not-found' satisfies ErrorCode });
		}
		return { removedText };
	}
};

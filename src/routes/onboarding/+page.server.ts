import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { toValidationCode, type ErrorCode } from '#lib/contracts/ErrorContract.ts';
import { completeOnboardingSchema } from '#lib/contracts/UserProfileContract.ts';
import { AccessGuard } from '#lib/server/access/AccessGuard.ts';
import { courseCatalogService } from '#lib/server/catalog/CourseCatalogService.ts';
import { demoCatalogLoader } from '#lib/server/catalog/DemoCatalogLoader.ts';
import { BlockedTermError } from '#lib/server/profanity/ProfanityFilter.ts';
import { userProfileService } from '#lib/server/users/UserProfileService.ts';
import type { Actions, PageServerLoad } from './$types';
import { FormActionBody } from '#lib/server/http/FormActionBody.ts';

export const load: PageServerLoad = async ({ locals }) => {
	const user = AccessGuard.requireAdmittedUser(locals);
	if (user.profile) redirect(303, '/');
	const { institutions } = await courseCatalogService.listInstitutions(user);
	return { institutions, isAdministrator: user.role === 'administrator' };
};

type OnboardingFieldErrors = Partial<
	Record<'primaryInstitutionId' | 'username' | 'displayName', ErrorCode>
>;

function rejectOnboarding(
	status: number,
	submitted: Record<keyof OnboardingFieldErrors, string>,
	errors: OnboardingFieldErrors,
	blockedTerm?: string
) {
	return fail(status, { submitted, errors, blockedTerm });
}

export const actions: Actions = {
	/** On a fresh database, an administrator can't reach the admin catalog page before onboarding. */
	loadDemoCatalog: async ({ locals }) => {
		const administrator = AccessGuard.requireAdministrator(locals);
		await demoCatalogLoader.loadDemoCatalog(administrator);
	},
	completeOnboarding: async ({ locals, request }) => {
		const user = AccessGuard.requireAdmittedUser(locals);
		const formData = await FormActionBody.read(request);
		const submitted = {
			primaryInstitutionId: String(formData.get('primaryInstitutionId') ?? ''),
			username: String(formData.get('username') ?? ''),
			displayName: String(formData.get('displayName') ?? '')
		};
		const parsed = completeOnboardingSchema.safeParse(submitted);
		if (!parsed.success) {
			const fieldErrors = z.flattenError(parsed.error).fieldErrors;
			return rejectOnboarding(400, submitted, {
				primaryInstitutionId: fieldErrors.primaryInstitutionId && 'school-required',
				username: toValidationCode(fieldErrors.username?.[0]),
				displayName: toValidationCode(fieldErrors.displayName?.[0])
			});
		}

		let result;
		try {
			result = await userProfileService.completeOnboarding(parsed.data, user);
		} catch (cause) {
			if (!(cause instanceof BlockedTermError)) throw cause;
			const field = cause.field === 'username' ? 'username' : 'displayName';
			return rejectOnboarding(422, submitted, { [field]: 'blocked-term' }, cause.term);
		}
		if (result.kind === 'username-unavailable') {
			return rejectOnboarding(409, submitted, { username: 'username-unavailable' });
		}
		if (result.kind === 'institution-not-found') {
			return rejectOnboarding(404, submitted, {
				primaryInstitutionId: 'institution-not-found'
			});
		}
		redirect(303, '/onboarding/courses');
	}
};

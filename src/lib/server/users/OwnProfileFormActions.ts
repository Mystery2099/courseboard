import { fail, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import {
	updateProfileSchema,
	type OwnProfileResponse
} from '#lib/contracts/UserProfileContract.ts';
import { toValidationCode, type ErrorCode } from '#lib/contracts/ErrorContract.ts';
import { AccessGuard } from '#lib/server/access/AccessGuard.ts';
import { BlockedTermError } from '#lib/server/profanity/ProfanityFilter.ts';
import { FormActionBody } from '#lib/server/http/FormActionBody.ts';
import { userProfileService } from '#lib/server/users/UserProfileService.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';

type ProfileFormEvent = Pick<RequestEvent, 'locals' | 'request'>;

const ONBOARDING_REQUIRED: ErrorCode = 'onboarding-required';
const INVALID_INPUT: ErrorCode = 'invalid-input';

/** The form actions behind the profile space's Account and Preferences pages. */
export class OwnProfileFormActions {
	static async updateDisplayName({ locals, request }: ProfileFormEvent) {
		const user = AccessGuard.requireAdmittedUser(locals);
		const displayName = String((await FormActionBody.read(request)).get('displayName') ?? '');
		const parsed = updateProfileSchema.safeParse({ displayName });
		if (!parsed.success) {
			const issueCode = z.flattenError(parsed.error).fieldErrors.displayName?.[0];
			return OwnProfileFormActions.rejectDisplayName(400, displayName, toValidationCode(issueCode));
		}
		let profile;
		try {
			profile = await userProfileService.updateProfile(parsed.data, user);
		} catch (cause) {
			if (!(cause instanceof BlockedTermError)) throw cause;
			return OwnProfileFormActions.rejectDisplayName(422, displayName, 'blocked-term', cause.term);
		}
		if (!profile) {
			return OwnProfileFormActions.rejectDisplayName(409, displayName, ONBOARDING_REQUIRED);
		}
		OwnProfileFormActions.applySavedProfile(user, profile);
		return { displayNameSaved: true };
	}

	static async updatePrimaryInstitutionVisibility({ locals, request }: ProfileFormEvent) {
		const user = AccessGuard.requireAdmittedUser(locals);
		const submitted = z
			.enum(['true', 'false'])
			.safeParse((await FormActionBody.read(request)).get('isPrimaryInstitutionHidden'));
		if (!submitted.success) {
			return fail(400, { institutionVisibilityError: INVALID_INPUT });
		}
		const profile = await userProfileService.updateProfile(
			{ isPrimaryInstitutionHidden: submitted.data === 'true' },
			user
		);
		if (!profile) return fail(409, { institutionVisibilityError: ONBOARDING_REQUIRED });
		OwnProfileFormActions.applySavedProfile(user, profile);
		return { institutionVisibilitySaved: true };
	}

	static async updateMediaLinkVisibility({ locals, request }: ProfileFormEvent) {
		const user = AccessGuard.requireAdmittedUser(locals);
		const submitted = z
			.enum(['true', 'false'])
			.safeParse((await FormActionBody.read(request)).get('showsMediaLinks'));
		if (!submitted.success) {
			return fail(400, { mediaLinkVisibilityError: INVALID_INPUT });
		}
		const profile = await userProfileService.updateProfile(
			{ showsMediaLinks: submitted.data === 'true' },
			user
		);
		if (!profile) return fail(409, { mediaLinkVisibilityError: ONBOARDING_REQUIRED });
		OwnProfileFormActions.applySavedProfile(user, profile);
		return { mediaLinkVisibilitySaved: true };
	}

	/**
	 * Without JavaScript the page load reruns within the action's request, where the current user was
	 * read before the update, so it is brought up to date here.
	 */
	private static applySavedProfile(user: ApplicationUser, saved: OwnProfileResponse): void {
		if (!user.profile) return;
		user.profile = {
			...user.profile,
			displayName: saved.displayName,
			isPrimaryInstitutionHidden: saved.isPrimaryInstitutionHidden,
			showsMediaLinks: saved.showsMediaLinks
		};
	}

	private static rejectDisplayName(
		status: number,
		displayName: string,
		displayNameError: ErrorCode | undefined,
		blockedTerm?: string
	) {
		return fail(status, { displayName, displayNameError, blockedTerm });
	}
}

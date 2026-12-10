import { AccessGuard } from '#lib/server/access/AccessGuard.ts';
import { OwnProfileFormActions } from '#lib/server/users/OwnProfileFormActions.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const user = AccessGuard.requireAdmittedUser(locals);
	return { canDeleteAccount: user.role !== 'administrator' };
};

export const actions: Actions = {
	updateDisplayName: OwnProfileFormActions.updateDisplayName,
	updatePrimaryInstitutionVisibility: OwnProfileFormActions.updatePrimaryInstitutionVisibility
};

import { error } from '@sveltejs/kit';
import { AccessGuard } from '#lib/server/access/AccessGuard.ts';
import { userProfileService } from '#lib/server/users/UserProfileService.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	const user = AccessGuard.requireAdmittedUser(locals);
	const profile = await userProfileService.getOwnProfile(user);
	if (!profile) {
		error(409, 'Finish setting up your profile first.', { code: 'onboarding-required' });
	}
	return { profile };
};

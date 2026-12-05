import { userProfileEndpoints } from '#lib/contracts/UserProfileContract.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';
import { userProfileService } from '#lib/server/users/UserProfileService.ts';

function onboardingRequired(): Response {
	return apiError(409, 'onboarding-required', 'Finish setting up your profile first.');
}

export const { GET } = ApiRoute.serve(
	userProfileEndpoints.getOwnProfile,
	'signed-in',
	async ({ actor }) => (await userProfileService.getOwnProfile(actor)) ?? onboardingRequired()
);

export const { POST } = ApiRoute.serve(
	userProfileEndpoints.completeOnboarding,
	'admitted',
	async ({ actor, body }) => {
		const result = await userProfileService.completeOnboarding(body, actor);
		switch (result.kind) {
			case 'completed':
				return result.profile;
			case 'already-onboarded':
				return apiError(409, 'already-onboarded', 'Your profile is already set up.');
			case 'username-unavailable':
				return apiError(409, 'username-unavailable', 'That username is taken.');
			case 'institution-not-found':
				return apiError(404, 'institution-not-found', 'This institution does not exist.');
		}
	}
);

export const { PATCH } = ApiRoute.serve(
	userProfileEndpoints.updateProfile,
	'onboarded',
	async ({ actor, body }) =>
		(await userProfileService.updateProfile(body, actor)) ?? onboardingRequired()
);

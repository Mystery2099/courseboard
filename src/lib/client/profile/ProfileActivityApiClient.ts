import { ApiRequest } from '#lib/client/ApiRequest.ts';
import {
	profileActivityEndpoints,
	type ProfileActivityPageResponse,
	type ProfileActivityType
} from '#lib/contracts/ProfileActivityContract.ts';

export const profileActivityQueryKeys = {
	all: ['profile-activity'] as const,
	list: (type: ProfileActivityType) => [...profileActivityQueryKeys.all, type] as const
};

export class ProfileActivityApiClient {
	static listOwnActivity(
		type: ProfileActivityType,
		after: string | null
	): Promise<ProfileActivityPageResponse> {
		return ApiRequest.send(profileActivityEndpoints.listOwnActivity, {
			query: { type, after: after ?? undefined }
		});
	}
}

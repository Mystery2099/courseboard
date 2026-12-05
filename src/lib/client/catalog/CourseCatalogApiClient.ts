import { ApiRequest } from '#lib/client/ApiRequest.ts';
import {
	courseCatalogEndpoints,
	type CourseBrowseResponse,
	type InstitutionListResponse
} from '#lib/contracts/CourseCatalogContract.ts';

export const courseCatalogQueryKeys = {
	institutions: () => ['catalog', 'institutions'] as const,
	courses: (institutionId: string) => ['catalog', 'courses', institutionId] as const
};

export class CourseCatalogApiClient {
	static listInstitutions(): Promise<InstitutionListResponse> {
		return ApiRequest.send(courseCatalogEndpoints.listInstitutions);
	}

	static browseCourses(institutionId: string, after: string | null): Promise<CourseBrowseResponse> {
		return ApiRequest.send(courseCatalogEndpoints.browseCourses, {
			query: { institutionId, after: after ?? undefined }
		});
	}
}

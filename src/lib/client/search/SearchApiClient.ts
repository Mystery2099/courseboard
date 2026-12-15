import { ApiRequest } from '#lib/client/ApiRequest.ts';
import { searchEndpoints, type CourseSearchResult } from '#lib/contracts/SearchContract.ts';

export const searchQueryKeys = {
	all: ['search'] as const,
	courseSuggestions: (prefix: string, institutionId: string) =>
		[...searchQueryKeys.all, 'course-suggestions', institutionId, prefix] as const
};

export class SearchApiClient {
	/** Courses whose code starts with `prefix`; an empty `institutionId` means every school. */
	static async suggestCourses(
		prefix: string,
		institutionId: string
	): Promise<CourseSearchResult[]> {
		const response = await ApiRequest.send(searchEndpoints.suggestCourses, {
			query: { prefix, institutionId }
		});
		return response.suggestions;
	}
}

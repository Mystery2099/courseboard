import { ApiRequest } from '#lib/client/ApiRequest.ts';
import {
	mentionEndpoints,
	type MentionListResponse,
	type MentionSuggestionResponse
} from '#lib/contracts/MentionContract.ts';

export const mentionQueryKeys = {
	all: ['mentions'] as const,
	list: () => [...mentionQueryKeys.all, 'list'] as const,
	suggestions: (prefix: string) => [...mentionQueryKeys.all, 'suggestions', prefix] as const
};

export class MentionApiClient {
	static listMentions(after: string | null): Promise<MentionListResponse> {
		return ApiRequest.send(mentionEndpoints.listMentions, {
			query: { after: after ?? undefined }
		});
	}

	/** People to mention whose username or display name starts with `prefix`, username matches first. */
	static async suggestPeople(prefix: string): Promise<MentionSuggestionResponse[]> {
		const response = await ApiRequest.send(mentionEndpoints.suggestPeople, { query: { prefix } });
		return response.suggestions;
	}
}

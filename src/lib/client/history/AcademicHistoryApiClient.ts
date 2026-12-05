import { ApiRequest } from '#lib/client/ApiRequest.ts';
import {
	academicHistoryEndpoints,
	type CreateHistoryEntryRequest,
	type OwnHistoryEntryResponse,
	type OwnHistoryResponse,
	type UpdateHistoryEntryRequest,
	type VisibleHistoryResponse
} from '#lib/contracts/AcademicHistoryContract.ts';

/**
 * Query keys for history data. Every key starts with `academic-history`, so a write can invalidate
 * the owner's list and the Preview as others list together.
 */
export const academicHistoryQueryKeys = {
	all: ['academic-history'] as const,
	own: () => [...academicHistoryQueryKeys.all, 'own'] as const,
	visible: (username: string) => [...academicHistoryQueryKeys.all, 'visible', username] as const
};

export class AcademicHistoryApiClient {
	static listOwnEntries(): Promise<OwnHistoryResponse> {
		return ApiRequest.send(academicHistoryEndpoints.listOwnEntries);
	}

	static listVisibleEntries(username: string): Promise<VisibleHistoryResponse> {
		return ApiRequest.send(academicHistoryEndpoints.listVisibleEntries, { params: { username } });
	}

	static createEntry(request: CreateHistoryEntryRequest): Promise<OwnHistoryEntryResponse> {
		return ApiRequest.send(academicHistoryEndpoints.createEntry, { body: request });
	}

	static updateEntry(
		entryId: string,
		request: UpdateHistoryEntryRequest
	): Promise<OwnHistoryEntryResponse> {
		return ApiRequest.send(academicHistoryEndpoints.updateEntry, {
			params: { entryId },
			body: request
		});
	}

	static deleteEntry(entryId: string): Promise<void> {
		return ApiRequest.send(academicHistoryEndpoints.deleteEntry, { params: { entryId } });
	}
}

import type { QueryClient } from '@tanstack/svelte-query';
import { reviewQueryKeys } from '#lib/client/content/ReviewApiClient.ts';
import {
	AcademicHistoryApiClient,
	academicHistoryQueryKeys
} from '#lib/client/history/AcademicHistoryApiClient.ts';
import type {
	CreateHistoryEntryRequest,
	OwnHistoryEntryResponse,
	UpdateHistoryEntryRequest
} from '#lib/contracts/AcademicHistoryContract.ts';

/**
 * Writes history entries and refreshes the history lists and review eligibility, which depends on
 * them. The refresh also follows a failed write, since the entry may have changed in another tab.
 * Each `onStored` runs as soon as the server confirms the write, before the refresh.
 */
export class AcademicHistoryMutations {
	constructor(private readonly queryClient: QueryClient) {}

	createEntry(
		request: CreateHistoryEntryRequest,
		onStored: (entry: OwnHistoryEntryResponse) => void = () => {}
	): Promise<OwnHistoryEntryResponse> {
		return this.refreshingAfter(() => AcademicHistoryApiClient.createEntry(request), onStored);
	}

	updateEntry(
		entryId: string,
		request: UpdateHistoryEntryRequest
	): Promise<OwnHistoryEntryResponse> {
		return this.refreshingAfter(
			() => AcademicHistoryApiClient.updateEntry(entryId, request),
			() => {}
		);
	}

	deleteEntry(entryId: string, onStored: () => void = () => {}): Promise<void> {
		return this.refreshingAfter(() => AcademicHistoryApiClient.deleteEntry(entryId), onStored);
	}

	private async refreshingAfter<T>(
		write: () => Promise<T>,
		onStored: (result: T) => void
	): Promise<T> {
		try {
			const result = await write();
			onStored(result);
			return result;
		} finally {
			await Promise.all([
				this.queryClient.invalidateQueries({ queryKey: academicHistoryQueryKeys.all }),
				this.queryClient.invalidateQueries({ queryKey: reviewQueryKeys.all })
			]);
		}
	}
}

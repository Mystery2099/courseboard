import type { QueryClient } from '@tanstack/svelte-query';
import { courseMembersQueryKeys } from '#lib/client/catalog/CourseMembersApiClient.ts';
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
 * Writes history entries and refreshes the history lists, review eligibility, and course member
 * lists, which depend on them. The refresh also follows a failed write, since the entry may have
 * changed in another tab. Each `onStored` runs as soon as the server confirms the write, before the
 * refresh.
 */
export class AcademicHistoryMutations {
	constructor(private readonly queryClient: QueryClient) {}

	createEntry(
		request: CreateHistoryEntryRequest,
		onStored: (entry: OwnHistoryEntryResponse) => void = () => {}
	): Promise<OwnHistoryEntryResponse> {
		return this.writeAndRefresh(() => AcademicHistoryApiClient.createEntry(request), onStored);
	}

	updateEntry(
		entryId: string,
		request: UpdateHistoryEntryRequest
	): Promise<OwnHistoryEntryResponse> {
		return this.writeAndRefresh(() => AcademicHistoryApiClient.updateEntry(entryId, request));
	}

	deleteEntry(entryId: string, onStored: () => void = () => {}): Promise<void> {
		return this.writeAndRefresh(() => AcademicHistoryApiClient.deleteEntry(entryId), onStored);
	}

	private async writeAndRefresh<T>(
		write: () => Promise<T>,
		onStored: (result: T) => void = () => {}
	): Promise<T> {
		let result: T;
		try {
			result = await write();
		} catch (error) {
			// Shows the failure at once instead of after the refetch.
			void this.refresh();
			throw error;
		}
		onStored(result);
		await this.refresh();
		return result;
	}

	private refresh(): Promise<unknown> {
		return Promise.all([
			this.queryClient.invalidateQueries({ queryKey: academicHistoryQueryKeys.all }),
			this.queryClient.invalidateQueries({ queryKey: reviewQueryKeys.all }),
			this.refreshCourseMembers()
		]);
	}

	/** A member list already loading may predate the write, so a fresh request replaces it. */
	private async refreshCourseMembers(): Promise<void> {
		await this.queryClient.cancelQueries({ queryKey: courseMembersQueryKeys.all });
		await this.queryClient.invalidateQueries({ queryKey: courseMembersQueryKeys.all });
	}
}

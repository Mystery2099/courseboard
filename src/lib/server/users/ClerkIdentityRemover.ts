import { clerkClient } from 'svelte-clerk/server';

/** Deletes a Clerk user, with its email addresses, password, photo, and sessions. */
export class ClerkIdentityRemover {
	/** An identity that is already gone counts as deleted, so a retry after a partial failure succeeds. */
	async deleteIdentity(clerkUserId: string): Promise<void> {
		try {
			await clerkClient.users.deleteUser(clerkUserId);
		} catch (cause) {
			if (ClerkIdentityRemover.isNotFound(cause)) return;
			throw cause;
		}
	}

	private static isNotFound(cause: unknown): boolean {
		return typeof cause === 'object' && cause !== null && 'status' in cause && cause.status === 404;
	}
}

export const clerkIdentityRemover = new ClerkIdentityRemover();

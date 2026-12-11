import { clerkClient } from 'svelte-clerk/server';

interface CachedProfilePhoto {
	imageUrl: string | null;
	expiresAt: number;
}

/** Profile photos are uploaded through Clerk's account settings and stay there. */
export class ProfilePhotoLookup {
	/** A stalled Clerk request shouldn't hold up the profile page; initials are shown instead. */
	private static readonly TIMEOUT_MILLISECONDS = 3_000;
	private static readonly PHOTO_TTL_MILLISECONDS = 5 * 60 * 1000;
	private static readonly MISSING_PHOTO_TTL_MILLISECONDS = 60 * 1000;
	private static readonly MAX_CACHE_ENTRIES = 500;

	private readonly cache = new Map<string, CachedProfilePhoto>();

	/** Null when the user has no photo or Clerk can't be reached in time. */
	async findImageUrl(clerkUserId: string): Promise<string | null> {
		const now = Date.now();
		const cached = this.cache.get(clerkUserId);
		if (cached) {
			if (cached.expiresAt > now) {
				// Refresh LRU position so frequently viewed profiles stay cached.
				this.cache.delete(clerkUserId);
				this.cache.set(clerkUserId, cached);
				return cached.imageUrl;
			}
			this.cache.delete(clerkUserId);
		}

		let timer: ReturnType<typeof setTimeout> | undefined;
		const timeout = new Promise<never>((_, reject) => {
			timer = setTimeout(
				() => reject(new Error('The Clerk photo lookup timed out.')),
				ProfilePhotoLookup.TIMEOUT_MILLISECONDS
			);
		});
		try {
			const clerkUser = await Promise.race([clerkClient.users.getUser(clerkUserId), timeout]);
			const imageUrl = clerkUser.hasImage ? clerkUser.imageUrl : null;
			this.remember(
				clerkUserId,
				imageUrl,
				now +
					(imageUrl
						? ProfilePhotoLookup.PHOTO_TTL_MILLISECONDS
						: ProfilePhotoLookup.MISSING_PHOTO_TTL_MILLISECONDS)
			);
			return imageUrl;
		} catch (cause) {
			console.warn('Could not load a Clerk profile photo:', cause);
			return null;
		} finally {
			clearTimeout(timer);
		}
	}

	private remember(clerkUserId: string, imageUrl: string | null, expiresAt: number): void {
		if (this.cache.size >= ProfilePhotoLookup.MAX_CACHE_ENTRIES) {
			const oldestKey = this.cache.keys().next().value;
			if (oldestKey !== undefined) this.cache.delete(oldestKey);
		}
		this.cache.set(clerkUserId, { imageUrl, expiresAt });
	}
}

export const profilePhotoLookup = new ProfilePhotoLookup();

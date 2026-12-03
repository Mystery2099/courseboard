import { usernameSchema } from '#lib/contracts/UserProfileContract.ts';
import { AccessDeniedError, AccessPolicy } from '#lib/server/access/AccessPolicy.ts';
import type { ApplicationUser } from './ApplicationUser.ts';
import {
	applicationUserRepository,
	type ApplicationUserRepository
} from './ApplicationUserRepository.ts';

/**
 * Administrators suspend and reinstate members. A suspended account keeps its records but fails every
 * admission check, so its next request is refused. Administrators can't be suspended.
 */
export class AccountSuspensionService {
	constructor(private readonly users: ApplicationUserRepository) {}

	/** Returns false when no onboarded member has that username. */
	async setSuspended(
		username: string,
		isSuspended: boolean,
		actor: ApplicationUser | null
	): Promise<boolean> {
		AccessPolicy.requireAdministrator(actor);
		const parsedUsername = usernameSchema.safeParse(username);
		if (!parsedUsername.success) return false;
		const user = await this.users.findPublicProfileByUsername(parsedUsername.data);
		if (!user) return false;
		if (user.role === 'administrator') {
			throw new AccessDeniedError('forbidden', "Administrators can't be suspended.");
		}
		return this.users.setMemberStatus(user._id, isSuspended ? 'suspended' : 'active');
	}
}

export const accountSuspensionService = new AccountSuspensionService(applicationUserRepository);

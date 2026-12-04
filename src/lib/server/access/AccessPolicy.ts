import type { RequestErrorCode } from '#lib/contracts/ErrorContract.ts';
import type { ApplicationUser, OnboardedUser } from '#lib/server/users/ApplicationUser.ts';

export class AccessDeniedError extends Error {
	constructor(
		readonly code: Extract<
			RequestErrorCode,
			'unauthenticated' | 'not-admitted' | 'suspended' | 'onboarding-required' | 'forbidden'
		>,
		message: string
	) {
		super(message);
	}
}

/** Transport-independent application permissions, shared by services and realtime. */
export class AccessPolicy {
	static requireAdmittedUser(user: ApplicationUser | null): ApplicationUser {
		if (!user || user.status === 'deleted') {
			throw new AccessDeniedError('not-admitted', 'Application admission is required.');
		}
		if (user.status !== 'active') {
			throw new AccessDeniedError('suspended', 'Your account is suspended.');
		}
		return user;
	}

	/** Posting needs a username and display name, which exist only after onboarding. */
	static requireOnboardedUser(user: ApplicationUser | null): OnboardedUser {
		const actor = this.requireAdmittedUser(user);
		if (!actor.profile) {
			throw new AccessDeniedError('onboarding-required', 'Finish setting up your profile first.');
		}
		return { ...actor, profile: actor.profile };
	}

	static requireAdministrator(user: ApplicationUser | null): ApplicationUser {
		const actor = this.requireAdmittedUser(user);
		if (actor.role !== 'administrator') {
			throw new AccessDeniedError('forbidden', 'Only administrators can do this.');
		}
		return actor;
	}

	static requireIdentity(clerkUserId: string | null): string {
		if (!clerkUserId) throw new AccessDeniedError('unauthenticated', 'Sign in first.');
		return clerkUserId;
	}
}

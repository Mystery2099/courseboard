import type { ObjectId } from 'mongodb';

export const USERS_COLLECTION_NAME = 'users';

export type UserRole = 'member' | 'administrator';

/** A deleted account is never admitted again; its record stays so retained content shows "Deleted user". */
export type AccountStatus = 'active' | 'suspended' | 'deleted';

/**
 * An admitted application account, linked to its Clerk identity by `clerkUserId`. Credentials and
 * email addresses stay in Clerk. Profile fields are absent until onboarding sets them together, and
 * again after the account is deleted.
 */
export interface ApplicationUserDocument {
	_id: ObjectId;
	clerkUserId: string;
	role: UserRole;
	status: AccountStatus;
	/** Null for the bootstrap administrator, who is admitted without an invitation. */
	admittedByInvitationId: ObjectId | null;
	admittedAt: Date;
	/** Lowercase and unique among onboarded users. Changing it is deferred. */
	username?: string;
	displayName?: string;
	primaryInstitutionId?: ObjectId;
	/** Absent means shown. The school still sets the user's own discovery default either way. */
	primaryInstitutionHidden?: boolean;
	/** Absent means hidden: a bare image, GIF, or video link on its own line shows only its preview. */
	mediaLinksShown?: boolean;
	onboardedAt?: Date;
	/** The course page opened most recently, resumed after sign-in. Absent until the first visit. */
	lastVisitedCourseId?: ObjectId;
	/** Set before an account deletion starts and cleared when it finishes, so a sweep can finish it. */
	deletionRequestedAt?: Date;
	deletedAt?: Date;
}

export interface ApplicationUserProfile {
	username: string;
	displayName: string;
	primaryInstitutionId: string;
	isPrimaryInstitutionHidden: boolean;
	showsMediaLinks: boolean;
}

/** The fields request handling needs about the current user. */
export interface ApplicationUser {
	id: string;
	clerkUserId: string;
	role: UserRole;
	status: AccountStatus;
	/** Null until onboarding is complete. */
	profile: ApplicationUserProfile | null;
}

export type OnboardedUser = ApplicationUser & { profile: ApplicationUserProfile };

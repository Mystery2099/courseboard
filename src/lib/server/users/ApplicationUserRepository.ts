import type { ClientSession, Collection, ObjectId } from 'mongodb';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { MongoErrorClassifier } from '#lib/server/persistence/MongoErrorClassifier.ts';
import {
	USERS_COLLECTION_NAME,
	type ApplicationUser,
	type AccountStatus,
	type ApplicationUserDocument,
	type UserRole
} from './ApplicationUser.ts';

export interface OnboardingProfile {
	username: string;
	displayName: string;
	primaryInstitutionId: ObjectId;
}

/**
 * Someone's profile as another admitted user may see it, never with the email address. Role and status
 * are for permission checks and administrators, not for display to everyone.
 */
export interface PublicProfileRecord {
	_id: ObjectId;
	clerkUserId: string;
	role: UserRole;
	status: AccountStatus;
	username: string;
	displayName: string;
	/** Null when the user hides their primary institution. */
	primaryInstitutionId: ObjectId | null;
}

/** The profile fields a user may change after onboarding. */
export interface ProfileChanges {
	displayName?: string;
	primaryInstitutionHidden?: boolean;
	mediaLinksShown?: boolean;
}

export type ProfileCreationOutcome = 'created' | 'already-onboarded' | 'username-unavailable';

export class ApplicationUserRepository {
	private static readonly CURRENT_USER_PROJECTION = {
		_id: 1,
		clerkUserId: 1,
		role: 1,
		status: 1,
		username: 1,
		displayName: 1,
		primaryInstitutionId: 1,
		primaryInstitutionHidden: 1,
		mediaLinksShown: 1
	} as const;

	private collection(): Collection<ApplicationUserDocument> {
		return mongoClientProvider
			.getDatabase()
			.collection<ApplicationUserDocument>(USERS_COLLECTION_NAME);
	}

	async ensureIndexes(): Promise<void> {
		await this.collection().createIndex({ clerkUserId: 1 }, { unique: true });
		// Partial, because accounts that haven't finished onboarding have no username yet.
		await this.collection().createIndex(
			{ username: 1 },
			{ unique: true, partialFilterExpression: { username: { $type: 'string' } } }
		);
		await this.collection().createIndex({ deletionRequestedAt: 1 }, { sparse: true });
		// Serves people search and mention suggestions ordered by display name without scanning all users.
		await this.collection().createIndex({ status: 1, displayName: 1, _id: 1 });
	}

	async findByClerkUserId(
		clerkUserId: string,
		session?: ClientSession
	): Promise<ApplicationUser | null> {
		const document = await this.collection().findOne(
			{ clerkUserId },
			{ projection: ApplicationUserRepository.CURRENT_USER_PROJECTION, session }
		);
		return document ? ApplicationUserRepository.toApplicationUser(document) : null;
	}

	async insert(
		clerkUserId: string,
		role: UserRole,
		admittedByInvitationId: ObjectId | null,
		admittedAt: Date,
		session?: ClientSession
	): Promise<void> {
		await this.collection().insertOne(
			{
				clerkUserId,
				role,
				status: 'active',
				admittedByInvitationId,
				admittedAt
			} as ApplicationUserDocument,
			{ session }
		);
	}

	/** Atomically creates the user with `role` unless one already exists for this Clerk identity. */
	async insertIfAbsent(clerkUserId: string, role: UserRole, admittedAt: Date): Promise<void> {
		await this.collection().updateOne(
			{ clerkUserId },
			{
				$setOnInsert: {
					clerkUserId,
					role,
					status: 'active',
					admittedByInvitationId: null,
					admittedAt
				}
			},
			{ upsert: true }
		);
	}

	/** Sets every profile field at once, only if onboarding hasn't already set them. */
	async createProfile(
		userId: ObjectId,
		profile: OnboardingProfile,
		onboardedAt: Date
	): Promise<ProfileCreationOutcome> {
		try {
			const result = await this.collection().updateOne(
				{ _id: userId, username: { $exists: false }, status: { $ne: 'deleted' } },
				{ $set: { ...profile, onboardedAt } }
			);
			return result.matchedCount === 1 ? 'created' : 'already-onboarded';
		} catch (cause) {
			if (MongoErrorClassifier.isDuplicateKeyError(cause)) {
				return 'username-unavailable';
			}
			throw cause;
		}
	}

	/** Returns false when the user hasn't finished onboarding. */
	async updateProfile(userId: ObjectId, changes: ProfileChanges): Promise<boolean> {
		const result = await this.collection().updateOne(
			{ _id: userId, username: { $exists: true } },
			{ $set: changes }
		);
		return result.matchedCount === 1;
	}

	/**
	 * Empties an active account down to its id, role, and Clerk user id, which the unique index needs
	 * and which no longer names anyone once the Clerk identity is deleted. Returns the invitation that
	 * admitted it, or undefined when no active account matched.
	 */
	async markDeleted(
		userId: ObjectId,
		deletedAt: Date,
		session: ClientSession
	): Promise<{ admittedByInvitationId: ObjectId | null } | undefined> {
		const before = await this.collection().findOneAndUpdate(
			{ _id: userId, status: 'active' },
			{
				$set: { status: 'deleted', deletedAt, admittedByInvitationId: null },
				$unset: {
					username: '',
					displayName: '',
					primaryInstitutionId: '',
					primaryInstitutionHidden: '',
					mediaLinksShown: '',
					onboardedAt: '',
					lastVisitedCourseId: '',
					deletionRequestedAt: ''
				}
			},
			{ projection: { _id: 0, admittedByInvitationId: 1 }, returnDocument: 'before', session }
		);
		return before ? { admittedByInvitationId: before.admittedByInvitationId ?? null } : undefined;
	}

	async markDeletionRequested(userId: ObjectId, requestedAt: Date): Promise<void> {
		await this.collection().updateOne(
			{ _id: userId, status: 'active' },
			{ $set: { deletionRequestedAt: requestedAt } }
		);
	}

	async clearDeletionRequest(userId: ObjectId): Promise<void> {
		await this.collection().updateOne(
			{ _id: userId, status: 'active' },
			{ $unset: { deletionRequestedAt: '' } }
		);
	}

	/** Accounts whose deletion was requested before `requestedBefore` but never finished. */
	findUnfinishedDeletions(
		requestedBefore: Date,
		limit: number
	): Promise<{ _id: ObjectId; clerkUserId: string }[]> {
		return this.collection()
			.find(
				{ status: 'active', deletionRequestedAt: { $lt: requestedBefore } },
				{ projection: { _id: 1, clerkUserId: 1 } }
			)
			.limit(limit)
			.toArray();
	}

	/** Only onboarded users have a username, so this never finds an unfinished account. */
	async findIdByUsername(username: string): Promise<ObjectId | null> {
		const document = await this.collection().findOne({ username }, { projection: { _id: 1 } });
		return document?._id ?? null;
	}

	/** The active, onboarded accounts among `usernames`: the people a post may mention. */
	async findMentionableByUsernames(
		usernames: readonly string[]
	): Promise<{ _id: ObjectId; username: string }[]> {
		if (usernames.length === 0) return [];
		const documents = await this.collection()
			.find(
				{ username: { $in: [...usernames] }, status: 'active' },
				{ projection: { _id: 1, username: 1 } }
			)
			.toArray();
		return documents.flatMap(({ _id, username }) => (username ? [{ _id, username }] : []));
	}

	/**
	 * Matches members only, so an administrator can never be suspended, and never a deleted account.
	 * Returns the status the member had before, or null when no member matched.
	 */
	async setMemberStatus(
		userId: ObjectId,
		status: AccountStatus,
		session: ClientSession
	): Promise<AccountStatus | null> {
		const before = await this.collection().findOneAndUpdate(
			{ _id: userId, role: 'member', status: { $ne: 'deleted' } },
			{ $set: { status } },
			{ projection: { _id: 0, status: 1 }, returnDocument: 'before', session }
		);
		return before?.status ?? null;
	}

	async findPublicProfileByUsername(username: string): Promise<PublicProfileRecord | null> {
		const document = await this.collection().findOne(
			{ username },
			{
				projection: {
					_id: 1,
					clerkUserId: 1,
					role: 1,
					status: 1,
					username: 1,
					displayName: 1,
					primaryInstitutionId: 1,
					primaryInstitutionHidden: 1
				}
			}
		);
		if (!document?.username || !document.displayName) return null;
		return {
			_id: document._id,
			clerkUserId: document.clerkUserId,
			role: document.role,
			status: document.status,
			username: document.username,
			displayName: document.displayName,
			// A hidden school is dropped here, so no caller can pass it on by accident.
			primaryInstitutionId: document.primaryInstitutionHidden
				? null
				: (document.primaryInstitutionId ?? null)
		};
	}

	async updateLastVisitedCourse(userId: ObjectId, courseId: ObjectId): Promise<void> {
		await this.collection().updateOne(
			{ _id: userId, status: { $ne: 'deleted' } },
			{ $set: { lastVisitedCourseId: courseId } }
		);
	}

	async findLastVisitedCourseId(userId: ObjectId): Promise<ObjectId | null> {
		const document = await this.collection().findOne(
			{ _id: userId },
			{ projection: { lastVisitedCourseId: 1 } }
		);
		return document?.lastVisitedCourseId ?? null;
	}

	private static toApplicationUser(
		document: Pick<
			ApplicationUserDocument,
			| '_id'
			| 'clerkUserId'
			| 'role'
			| 'status'
			| 'username'
			| 'displayName'
			| 'primaryInstitutionId'
			| 'primaryInstitutionHidden'
			| 'mediaLinksShown'
		>
	): ApplicationUser {
		const { username, displayName, primaryInstitutionId } = document;
		return {
			id: document._id.toHexString(),
			clerkUserId: document.clerkUserId,
			role: document.role,
			status: document.status,
			profile:
				username && displayName && primaryInstitutionId
					? {
							username,
							displayName,
							primaryInstitutionId: primaryInstitutionId.toHexString(),
							isPrimaryInstitutionHidden: document.primaryInstitutionHidden === true,
							showsMediaLinks: document.mediaLinksShown === true
						}
					: null
		};
	}
}

export const applicationUserRepository = new ApplicationUserRepository();

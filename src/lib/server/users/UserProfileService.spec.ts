import { afterEach, describe, expect, it, vi } from 'vitest';
import { ObjectId } from 'mongodb';
import { completeOnboardingSchema } from '#lib/contracts/UserProfileContract.ts';
import { InstitutionRepository } from '#lib/server/catalog/InstitutionRepository.ts';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import type { ApplicationUser } from './ApplicationUser.ts';
import { ApplicationUserRepository } from './ApplicationUserRepository.ts';
import { ProfilePhotoLookup } from './ProfilePhotoLookup.ts';
import { UserProfileService } from './UserProfileService.ts';
import { ProfanityFilter } from '#lib/server/profanity/ProfanityFilter.ts';
import { ProfanityTermRepository } from '#lib/server/profanity/ProfanityTermRepository.ts';

vi.mock('svelte-clerk/server', () => ({ clerkClient: { users: { getUser: vi.fn() } } }));

const institutionId = new ObjectId('000000000000000000000002');
const newStudent: ApplicationUser = {
	id: '000000000000000000000001',
	clerkUserId: 'student',
	role: 'member',
	status: 'active',
	profile: null
};
const onboardingRequest = {
	primaryInstitutionId: institutionId.toHexString(),
	username: '  Alex_M ',
	displayName: 'Alex   Morgan'
};

function createProfanityFilterWithoutTerms() {
	const terms = new ProfanityTermRepository();
	vi.spyOn(terms, 'findAll').mockResolvedValue([]);
	return new ProfanityFilter(terms);
}

function createService() {
	const users = new ApplicationUserRepository();
	const institutions = new InstitutionRepository();
	vi.spyOn(DatabaseIndexInitializer, 'ensureIndexes').mockResolvedValue();
	vi.spyOn(institutions, 'findById').mockResolvedValue({
		_id: institutionId,
		name: 'Alfred State College'
	});
	const profilePhotos = new ProfilePhotoLookup();
	vi.spyOn(profilePhotos, 'findImageUrl').mockResolvedValue(null);
	return {
		service: new UserProfileService(
			users,
			institutions,
			profilePhotos,
			createProfanityFilterWithoutTerms()
		),
		users,
		institutions
	};
}

afterEach(() => vi.restoreAllMocks());

describe('user profile service', () => {
	it('creates a normalized profile for the acting user only', async () => {
		const { service, users } = createService();
		const createProfile = vi.spyOn(users, 'createProfile').mockResolvedValue('created');

		const result = await service.completeOnboarding(
			completeOnboardingSchema.parse(onboardingRequest),
			newStudent
		);

		expect(result).toEqual({
			kind: 'completed',
			profile: {
				username: 'alex_m',
				displayName: 'Alex Morgan',
				primaryInstitution: { id: institutionId.toHexString(), name: 'Alfred State College' },
				isPrimaryInstitutionHidden: false,
				showsMediaLinks: false
			}
		});
		expect(createProfile).toHaveBeenCalledWith(
			new ObjectId(newStudent.id),
			{ username: 'alex_m', displayName: 'Alex Morgan', primaryInstitutionId: institutionId },
			expect.any(Date)
		);
	});

	it.each(['Admin', 'deleted_user'])('refuses reserved usernames: %s', async (username) => {
		const { service, users } = createService();
		const createProfile = vi.spyOn(users, 'createProfile');

		const result = await service.completeOnboarding(
			completeOnboardingSchema.parse({ ...onboardingRequest, username }),
			newStudent
		);

		expect(result).toEqual({ kind: 'username-unavailable' });
		expect(createProfile).not.toHaveBeenCalled();
	});

	it('reports a username another user already holds', async () => {
		const { service, users } = createService();
		vi.spyOn(users, 'createProfile').mockResolvedValue('username-unavailable');

		expect(
			await service.completeOnboarding(
				completeOnboardingSchema.parse(onboardingRequest),
				newStudent
			)
		).toEqual({
			kind: 'username-unavailable'
		});
	});

	it('refuses an institution that does not exist', async () => {
		const { service, users, institutions } = createService();
		vi.spyOn(institutions, 'findById').mockResolvedValue(null);
		const createProfile = vi.spyOn(users, 'createProfile');

		expect(
			await service.completeOnboarding(
				completeOnboardingSchema.parse(onboardingRequest),
				newStudent
			)
		).toEqual({
			kind: 'institution-not-found'
		});
		expect(createProfile).not.toHaveBeenCalled();
	});

	it('never replaces an existing profile', async () => {
		const { service, users } = createService();
		const createProfile = vi.spyOn(users, 'createProfile');
		const onboardedStudent = {
			...newStudent,
			profile: {
				username: 'alex_m',
				displayName: 'Alex',
				primaryInstitutionId: institutionId.toHexString(),
				isPrimaryInstitutionHidden: false,
				showsMediaLinks: false
			}
		};

		expect(
			await service.completeOnboarding(
				completeOnboardingSchema.parse(onboardingRequest),
				onboardedStudent
			)
		).toEqual({
			kind: 'already-onboarded'
		});
		expect(createProfile).not.toHaveBeenCalled();
	});

	it.each([
		{ ...onboardingRequest, username: 'a b' },
		{ ...onboardingRequest, displayName: '   ' },
		{ ...onboardingRequest, primaryInstitutionId: 'not-an-id' }
	])('rejects invalid input: %j', (input) => {
		expect(completeOnboardingSchema.safeParse(input).success).toBe(false);
	});

	it.each([null, { ...newStudent, status: 'suspended' as const }])(
		'rejects accounts without active admission: %j',
		async (actor) => {
			const { service, users } = createService();
			const createProfile = vi.spyOn(users, 'createProfile');

			await expect(
				service.completeOnboarding(completeOnboardingSchema.parse(onboardingRequest), actor)
			).rejects.toThrow();
			expect(createProfile).not.toHaveBeenCalled();
		}
	);

	it('shows another user only their public profile fields', async () => {
		const { service, users } = createService();
		const findProfile = vi.spyOn(users, 'findPublicProfileByUsername').mockResolvedValue({
			_id: new ObjectId('000000000000000000000005'),
			clerkUserId: 'classmate',
			role: 'member',
			status: 'suspended',
			username: 'sam_r',
			displayName: 'Sam R.',
			primaryInstitutionId: institutionId
		});

		const profile = await service.getPublicProfile('Sam_R', newStudent);

		expect(findProfile).toHaveBeenCalledWith('sam_r');
		expect(profile).toEqual({
			username: 'sam_r',
			displayName: 'Sam R.',
			imageUrl: null,
			primaryInstitution: { id: institutionId.toHexString(), name: 'Alfred State College' },
			isOwnProfile: false,
			suspension: null
		});
		const administrator = { ...newStudent, role: 'administrator' as const };
		expect(await service.getPublicProfile('sam_r', administrator)).toMatchObject({
			suspension: { isSuspended: true }
		});
	});

	it('leaves a hidden primary institution out of the public profile', async () => {
		const { service, users, institutions } = createService();
		vi.spyOn(users, 'findPublicProfileByUsername').mockResolvedValue({
			_id: new ObjectId(newStudent.id),
			clerkUserId: 'student',
			role: 'member',
			status: 'active',
			username: 'alex_m',
			displayName: 'Alex',
			primaryInstitutionId: null
		});

		const profile = await service.getPublicProfile('alex_m', newStudent);

		expect(profile).toMatchObject({ primaryInstitution: null, isOwnProfile: true });
		expect(institutions.findById).not.toHaveBeenCalled();
	});

	it('hides the primary institution without touching other profile fields', async () => {
		const { service, users } = createService();
		const updateProfile = vi.spyOn(users, 'updateProfile').mockResolvedValue(true);
		const onboardedStudent = {
			...newStudent,
			profile: {
				username: 'alex_m',
				displayName: 'Alex',
				primaryInstitutionId: institutionId.toHexString(),
				isPrimaryInstitutionHidden: false,
				showsMediaLinks: false
			}
		};

		const profile = await service.updateProfile(
			{ isPrimaryInstitutionHidden: true },
			onboardedStudent
		);

		expect(updateProfile).toHaveBeenCalledWith(new ObjectId(newStudent.id), {
			primaryInstitutionHidden: true
		});
		expect(profile).toMatchObject({ displayName: 'Alex', isPrimaryInstitutionHidden: true });
	});

	it.each(['nobody', 'not a username'])(
		'reports a username no onboarded user has: %s',
		async (username) => {
			const { service, users } = createService();
			vi.spyOn(users, 'findPublicProfileByUsername').mockResolvedValue(null);

			expect(await service.getPublicProfile(username, newStudent)).toBeNull();
		}
	);
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { ObjectId, type ClientSession } from 'mongodb';
import { clerkClient } from 'svelte-clerk/server';
import { FixedWindowRateLimiter } from '#lib/server/limits/FixedWindowRateLimiter.ts';
import { RateLimitExceededError } from '#lib/server/limits/RateLimitExceededError.ts';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import type { FieldCipher } from '#lib/server/security/FieldCipher.ts';
import { fieldCipherProvider } from '#lib/server/security/FieldCipherProvider.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import { ApplicationUserRepository } from '#lib/server/users/ApplicationUserRepository.ts';
import { AdmissionService } from './AdmissionService.ts';
import { InvitationRepository } from './InvitationRepository.ts';

vi.mock('svelte-clerk/server', () => ({
	clerkClient: { users: { getUser: vi.fn(), updateUser: vi.fn() } }
}));

const administrator: ApplicationUser = {
	id: '000000000000000000000001',
	clerkUserId: 'administrator',
	role: 'administrator',
	status: 'active',
	profile: null
};

function createRedemptionLimiter(): FixedWindowRateLimiter {
	return new FixedWindowRateLimiter(10, 60 * 60 * 1000);
}

afterEach(() => vi.restoreAllMocks());

describe('invitation service boundary', () => {
	it.each([
		null,
		{ ...administrator, role: 'member' as const },
		{ ...administrator, status: 'suspended' as const }
	])('rejects unauthorized administration before accessing persistence: %j', async (actor) => {
		const invitations = new InvitationRepository();
		const insert = vi.spyOn(invitations, 'insert');
		const revoke = vi.spyOn(invitations, 'revoke');
		const findPending = vi.spyOn(invitations, 'findPending');
		const service = new AdmissionService(
			new ApplicationUserRepository(),
			invitations,
			createRedemptionLimiter()
		);

		await expect(service.createInvitation('student@example.edu', actor)).rejects.toThrow();
		expect(() => service.revokeInvitation(administrator.id, actor)).toThrow();
		await expect(service.listInvitations(actor)).rejects.toThrow();
		expect(insert).not.toHaveBeenCalled();
		expect(revoke).not.toHaveBeenCalled();
		expect(findPending).not.toHaveBeenCalled();
	});

	it('returns serialized listing fields without persistence internals', async () => {
		const invitations = new InvitationRepository();
		const createdAt = new Date('2026-11-07T12:00:00Z');
		const expiresAt = new Date('2099-11-14T12:00:00Z');
		vi.spyOn(invitations, 'findPending').mockResolvedValue([
			{
				_id: new ObjectId(administrator.id),
				email: 'student@example.edu',
				createdAt,
				expiresAt,
				revokedAt: null,
				redeemedAt: null
			}
		]);
		vi.spyOn(invitations, 'findRecentClosed').mockResolvedValue([]);
		const service = new AdmissionService(
			new ApplicationUserRepository(),
			invitations,
			createRedemptionLimiter()
		);

		expect(await service.listInvitations(administrator)).toEqual({
			pendingInvitations: [
				{
					id: administrator.id,
					email: 'student@example.edu',
					createdAt: createdAt.toISOString(),
					expiresAt: expiresAt.toISOString(),
					status: 'pending'
				}
			],
			hasMorePendingInvitations: false,
			closedInvitations: []
		});
	});

	it('requires a signed-in identity before redeeming', async () => {
		const service = new AdmissionService(
			new ApplicationUserRepository(),
			new InvitationRepository(),
			createRedemptionLimiter()
		);
		await expect(service.redeemInvitation('a'.repeat(43), null)).rejects.toThrow('Sign in first.');
	});

	it('stores only the token hash and records the authenticated administrator', async () => {
		const invitations = new InvitationRepository();
		const insert = vi.spyOn(invitations, 'insert').mockResolvedValue();
		const revoke = vi.spyOn(invitations, 'revoke').mockResolvedValue(true);
		const service = new AdmissionService(
			new ApplicationUserRepository(),
			invitations,
			createRedemptionLimiter()
		);
		const result = await service.createInvitation('Student@Example.EDU', administrator);

		expect(result.email).toBe('student@example.edu');
		expect(result.expiresAt).toBe(new Date(result.expiresAt).toISOString());
		expect(insert).toHaveBeenCalledWith(
			expect.objectContaining({
				createdByUserId: new ObjectId(administrator.id),
				tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/)
			})
		);
		expect(JSON.stringify(insert.mock.calls)).not.toContain(result.token);
		await expect(service.revokeInvitation(administrator.id, administrator)).resolves.toBe(true);
		expect(revoke).toHaveBeenCalledWith(new ObjectId(administrator.id), expect.any(Date));
	});

	it('turns off Clerk self-deletion when admitting, and admits nobody if Clerk fails', async () => {
		const users = new ApplicationUserRepository();
		const invitations = new InvitationRepository();
		vi.spyOn(DatabaseIndexInitializer, 'ensureIndexes').mockResolvedValue();
		vi.spyOn(fieldCipherProvider, 'getCipher').mockResolvedValue({} as FieldCipher);
		vi.spyOn(mongoClientProvider, 'startSession').mockReturnValue({
			withTransaction: (callback: () => Promise<unknown>) => callback(),
			endSession: async () => {}
		} as unknown as ClientSession);
		vi.mocked(clerkClient.users.getUser).mockResolvedValue({
			emailAddresses: [{ emailAddress: 'sam@example.edu', verification: { status: 'verified' } }]
		} as never);
		vi.spyOn(users, 'findByClerkUserId').mockResolvedValue(null);
		vi.spyOn(invitations, 'claim').mockResolvedValue({ _id: new ObjectId() });
		vi.spyOn(users, 'insert').mockResolvedValue();
		const service = new AdmissionService(users, invitations, createRedemptionLimiter());

		await expect(service.redeemInvitation('a'.repeat(43), 'user_sam')).resolves.toEqual({
			kind: 'admitted'
		});
		expect(clerkClient.users.updateUser).toHaveBeenCalledWith('user_sam', {
			deleteSelfEnabled: false
		});
		vi.mocked(clerkClient.users.updateUser).mockRejectedValueOnce(new Error('Clerk is down.'));
		await expect(service.redeemInvitation('a'.repeat(43), 'user_sam')).rejects.toThrow(
			'Clerk is down.'
		);
	});
	it('counts failed redemptions, so guessed tokens stop before reaching Clerk or MongoDB', async () => {
		const users = new ApplicationUserRepository();
		const invitations = new InvitationRepository();
		vi.spyOn(DatabaseIndexInitializer, 'ensureIndexes').mockResolvedValue();
		vi.spyOn(fieldCipherProvider, 'getCipher').mockResolvedValue({} as FieldCipher);
		const startSession = vi.spyOn(mongoClientProvider, 'startSession').mockReturnValue({
			withTransaction: (callback: () => Promise<unknown>) => callback(),
			endSession: async () => {}
		} as unknown as ClientSession);
		vi.mocked(clerkClient.users.getUser).mockResolvedValue({ emailAddresses: [] } as never);
		vi.spyOn(users, 'findByClerkUserId').mockResolvedValue(null);
		vi.spyOn(invitations, 'claim').mockResolvedValue(null);
		vi.spyOn(invitations, 'findByTokenHash').mockResolvedValue(null);
		let now = 0;
		const limiter = new FixedWindowRateLimiter(2, 60 * 60 * 1000, () => now);
		const service = new AdmissionService(users, invitations, limiter);

		for (const guess of ['a', 'b']) {
			await expect(service.redeemInvitation(guess.repeat(43), 'user_sam')).resolves.toEqual({
				kind: 'unavailable'
			});
		}
		vi.mocked(clerkClient.users.getUser).mockClear();
		startSession.mockClear();
		now = 15 * 60 * 1000;
		const refusal = service.redeemInvitation('c'.repeat(43), 'user_sam');
		await expect(refusal).rejects.toBeInstanceOf(RateLimitExceededError);
		await expect(refusal).rejects.toMatchObject({
			code: 'too-many-redemption-attempts',
			retryAfterSeconds: 45 * 60
		});
		expect(clerkClient.users.getUser).not.toHaveBeenCalled();
		expect(startSession).not.toHaveBeenCalled();
	});
});

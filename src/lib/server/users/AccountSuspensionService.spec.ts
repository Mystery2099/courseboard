import { afterEach, describe, expect, it, vi } from 'vitest';
import { ObjectId } from 'mongodb';
import { AccessDeniedError } from '#lib/server/access/AccessPolicy.ts';
import { AccountSuspensionService } from './AccountSuspensionService.ts';
import type { ApplicationUser } from './ApplicationUser.ts';
import {
	ApplicationUserRepository,
	type PublicProfileRecord
} from './ApplicationUserRepository.ts';

const administrator: ApplicationUser = {
	id: '000000000000000000000001',
	clerkUserId: 'administrator',
	role: 'administrator',
	status: 'active',
	profile: null
};
const member: PublicProfileRecord = {
	_id: new ObjectId('000000000000000000000002'),
	clerkUserId: 'member',
	role: 'member',
	status: 'active',
	username: 'sam_r',
	displayName: 'Sam R.',
	primaryInstitutionId: null
};

function createService(target: PublicProfileRecord | null = member) {
	const users = new ApplicationUserRepository();
	vi.spyOn(users, 'findPublicProfileByUsername').mockResolvedValue(target);
	const setMemberStatus = vi.spyOn(users, 'setMemberStatus').mockResolvedValue(true);
	return { service: new AccountSuspensionService(users), setMemberStatus };
}

afterEach(() => vi.restoreAllMocks());

describe('account suspension service', () => {
	it('lets an administrator suspend and reinstate a member', async () => {
		const { service, setMemberStatus } = createService();

		expect(await service.setSuspended('Sam_R', true, administrator)).toBe(true);
		expect(setMemberStatus).toHaveBeenLastCalledWith(member._id, 'suspended');
		expect(await service.setSuspended('sam_r', false, administrator)).toBe(true);
		expect(setMemberStatus).toHaveBeenLastCalledWith(member._id, 'active');
	});

	it('refuses members and never suspends an administrator', async () => {
		const { service, setMemberStatus } = createService({ ...member, role: 'administrator' });

		await expect(
			service.setSuspended('sam_r', true, { ...administrator, role: 'member' })
		).rejects.toBeInstanceOf(AccessDeniedError);
		await expect(service.setSuspended('sam_r', true, administrator)).rejects.toBeInstanceOf(
			AccessDeniedError
		);
		expect(setMemberStatus).not.toHaveBeenCalled();
	});
});

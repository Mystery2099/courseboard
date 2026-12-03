import { afterEach, describe, expect, it, vi } from 'vitest';
import { ObjectId, type ClientSession } from 'mongodb';
import { AccessDeniedError } from '#lib/server/access/AccessPolicy.ts';
import { ModerationActionRepository } from '#lib/server/moderation/ModerationActionRepository.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { RealtimeConnectionCloser } from '#lib/server/realtime/RealtimeConnectionCloser.ts';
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
	const setMemberStatus = vi.spyOn(users, 'setMemberStatus').mockResolvedValue('active');
	const moderationActions = new ModerationActionRepository();
	const recordAction = vi.spyOn(moderationActions, 'insert').mockResolvedValue();
	const connections = new RealtimeConnectionCloser();
	const closeConnections = vi.spyOn(connections, 'closeConnectionsOf').mockReturnValue();
	vi.spyOn(mongoClientProvider, 'runInTransaction').mockImplementation((work) =>
		work({} as ClientSession)
	);
	return {
		service: new AccountSuspensionService(users, moderationActions, connections),
		setMemberStatus,
		recordAction,
		closeConnections
	};
}

afterEach(() => vi.restoreAllMocks());

describe('account suspension service', () => {
	it('lets an administrator suspend and reinstate a member, closing their sockets and logging it', async () => {
		const { service, setMemberStatus, recordAction, closeConnections } = createService();

		expect(await service.setSuspended('Sam_R', true, administrator)).toBe(true);
		expect(setMemberStatus).toHaveBeenLastCalledWith(member._id, 'suspended', expect.anything());
		expect(closeConnections).toHaveBeenCalledExactlyOnceWith(member._id.toHexString());
		expect(recordAction).toHaveBeenLastCalledWith(
			expect.objectContaining({ kind: 'member-suspended', memberId: member._id }),
			expect.anything()
		);

		setMemberStatus.mockResolvedValue('suspended');
		expect(await service.setSuspended('sam_r', false, administrator)).toBe(true);
		expect(setMemberStatus).toHaveBeenLastCalledWith(member._id, 'active', expect.anything());
		expect(recordAction).toHaveBeenLastCalledWith(
			expect.objectContaining({ kind: 'member-reinstated' }),
			expect.anything()
		);
		expect(closeConnections).toHaveBeenCalledOnce();
	});

	it('logs nothing when the status was already set', async () => {
		const { service, recordAction } = createService();

		expect(await service.setSuspended('sam_r', false, administrator)).toBe(true);
		expect(recordAction).not.toHaveBeenCalled();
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

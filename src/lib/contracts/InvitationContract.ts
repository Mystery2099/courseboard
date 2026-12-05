import { z } from 'zod';
import { objectIdSchema } from './ApiContract.ts';
import { ApiEndpoint, emptyRequestBodySchema } from './ApiEndpoint.ts';

export const createInvitationSchema = z.object({ email: z.email().max(254) });
export const invitationIdSchema = objectIdSchema;
/** 32 random bytes encoded as unpadded base64url. */
export const invitationTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const redeemInvitationSchema = z.object({ token: invitationTokenSchema });

export type RedemptionResult =
	| { kind: 'admitted' }
	| { kind: 'already-admitted' }
	| { kind: 'email-mismatch' }
	| { kind: 'unavailable' };

export type InvitationStatus = 'pending' | 'expired' | 'revoked' | 'redeemed';

export interface InvitationSummaryResponse {
	id: string;
	email: string;
	createdAt: string;
	expiresAt: string;
	status: InvitationStatus;
}

export interface InvitationListResponse {
	pendingInvitations: InvitationSummaryResponse[];
	hasMorePendingInvitations: boolean;
	closedInvitations: InvitationSummaryResponse[];
}

export interface CreatedInvitationResponse {
	token: string;
	email: string;
	expiresAt: string;
}

export type RedemptionResponse = Extract<
	RedemptionResult,
	{ kind: 'admitted' | 'already-admitted' }
>;

export interface InvitationRevocationResponse {
	revoked: true;
}

export const invitationEndpoints = {
	listInvitations: ApiEndpoint.get('/api/invitations').returning<InvitationListResponse>(),
	createInvitation: ApiEndpoint.post('/api/invitations')
		.withJsonBody(createInvitationSchema)
		.creating<CreatedInvitationResponse>(),
	revokeInvitation: ApiEndpoint.post('/api/invitations/[invitationId]/revoke')
		.withJsonBody(emptyRequestBodySchema)
		.returning<InvitationRevocationResponse>(),
	/** Admission isn't required, since redeeming is how a signed-in identity becomes admitted. */
	redeemInvitation: ApiEndpoint.post('/api/invitations/redeem')
		.withJsonBody(redeemInvitationSchema)
		.returning<RedemptionResponse>()
};

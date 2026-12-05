import { invitationEndpoints } from '#lib/contracts/InvitationContract.ts';
import { admissionService } from '#lib/server/admission/AdmissionService.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { POST } = ApiRoute.serve(
	invitationEndpoints.revokeInvitation,
	'administrator',
	async ({ actor, params }) => {
		const isRevoked = await admissionService.revokeInvitation(params.invitationId, actor);
		return isRevoked
			? { revoked: true as const }
			: apiError(409, 'invitation-unavailable', 'This invitation cannot be revoked.');
	}
);

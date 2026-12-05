import { invitationEndpoints } from '#lib/contracts/InvitationContract.ts';
import { admissionService } from '#lib/server/admission/AdmissionService.ts';
import { apiError } from '#lib/server/http/ApiResponse.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { POST } = ApiRoute.serve(
	invitationEndpoints.redeemInvitation,
	'signed-in',
	async ({ identity, body }) => {
		const result = await admissionService.redeemInvitation(body.token, identity);
		switch (result.kind) {
			case 'admitted':
			case 'already-admitted':
				return result;
			case 'email-mismatch':
				return apiError(
					403,
					'email-mismatch',
					'Verify the invited email address before redeeming.'
				);
			case 'unavailable':
				return apiError(410, 'invitation-unavailable', 'This invitation is no longer available.');
		}
	}
);

import { invitationEndpoints } from '#lib/contracts/InvitationContract.ts';
import { admissionService } from '#lib/server/admission/AdmissionService.ts';
import { ApiRoute } from '#lib/server/http/ApiRoute.ts';

export const { GET } = ApiRoute.serve(
	invitationEndpoints.listInvitations,
	'signed-in',
	({ actor }) => admissionService.listInvitations(actor)
);

export const { POST } = ApiRoute.serve(
	invitationEndpoints.createInvitation,
	'administrator',
	({ actor, body }) => admissionService.createInvitation(body.email, actor)
);

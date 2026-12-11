import { courseBrowseQuerySchema } from '#lib/contracts/CourseCatalogContract.ts';
import { AccessGuard } from '#lib/server/access/AccessGuard.ts';
import { courseCatalogService } from '#lib/server/catalog/CourseCatalogService.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	const user = AccessGuard.requireAdmittedUser(locals);
	// Discovery defaults to the primary institution, but any school can be browsed.
	const requestedInstitutionId =
		url.searchParams.get('institutionId') ?? user.profile?.primaryInstitutionId;
	const parsedAfter = courseBrowseQuerySchema.shape.after.safeParse(
		url.searchParams.get('after') ?? undefined
	);
	return courseCatalogService.loadExploreCatalog(
		requestedInstitutionId,
		parsedAfter.success ? parsedAfter.data : undefined,
		user
	);
};

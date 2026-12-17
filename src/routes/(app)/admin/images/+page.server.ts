import { storedImageListQuerySchema } from '#lib/contracts/ImageContract.ts';
import { AccessGuard } from '#lib/server/access/AccessGuard.ts';
import { imageAdministrationService } from '#lib/server/media/ImageAdministrationService.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const administrator = AccessGuard.requireAdministrator(locals);
	const parsed = storedImageListQuerySchema.safeParse(Object.fromEntries(url.searchParams));
	const query = parsed.success ? parsed.data : { filter: 'all' as const };
	return { query, ...(await imageAdministrationService.listStoredImages(query, administrator)) };
};

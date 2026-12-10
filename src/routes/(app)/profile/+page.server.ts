import { AccessGuard } from '#lib/server/access/AccessGuard.ts';
import { academicHistoryService } from '#lib/server/history/AcademicHistoryService.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const user = AccessGuard.requireAdmittedUser(locals);
	const history = await academicHistoryService.listOwnEntries(user);
	return { history, historyLoadedAt: Date.now() };
};

import { redirect } from '@sveltejs/kit';
import { AccessGuard } from '#lib/server/access/AccessGuard.ts';
import { courseFollowingService } from '#lib/server/catalog/CourseFollowingService.ts';
import { courseModerationAccess } from '#lib/server/moderation/CourseModerationAccess.ts';
import { ReaderTimeZone } from '#lib/server/time/ReaderTimeZone.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, cookies }) => {
	const user = AccessGuard.requireAdmittedUser(locals);
	if (!user.profile) redirect(303, '/onboarding');
	return {
		profile: { username: user.profile.username, displayName: user.profile.displayName },
		messageDisplay: {
			showsMediaLinks: user.profile.showsMediaLinks,
			renderedTimeZone: ReaderTimeZone.read(cookies)
		},
		followedCourses: (await courseFollowingService.listFollowedCourses(user)).courses,
		/** Administrators reach every log under Admin instead. */
		isCourseModerator:
			user.role !== 'administrator' && (await courseModerationAccess.isCourseModerator(user))
	};
};
